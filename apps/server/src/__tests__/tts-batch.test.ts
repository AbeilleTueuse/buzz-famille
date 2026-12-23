import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDatabase, runMigrations } from '../db/index.js';
import { questions } from '../db/schema.js';
import {
  buildBatchJsonlLine,
  collectTtsBatches,
  loadBatchState,
  submitTtsBatches,
} from '../tts/batch-generator.js';

const tempDirs: string[] = [];

function createTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'buzz-tts-batch-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('Gemini Batch API TTS pipeline', () => {
  it('places speech_metadata inside parts and never in prompt text', () => {
    const line = buildBatchJsonlLine(
      'oqdb-1',
      'Quelle est la capitale de la France ?',
      'Style animateur.',
      'fr-fr-podcaster-2',
    );
    const parsed = JSON.parse(line) as {
      key: string;
      request: {
        contents: Array<{ parts: Array<{ text: string; speech_metadata: { style: string } }> }>;
        generationConfig: {
          responseModalities: string[];
          speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: string } } };
        };
      };
    };

    expect(parsed.key).toBe('oqdb-1');
    expect(parsed.request.contents[0]?.parts[0]?.text).toBe('Quelle est la capitale de la France ?');
    expect(parsed.request.contents[0]?.parts[0]?.speech_metadata.style).toBe('Style animateur.');
    expect(parsed.request.generationConfig.responseModalities).toEqual(['AUDIO']);
    expect(parsed.request.generationConfig.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName).toBe(
      'fr-fr-podcaster-2',
    );
  });

  it('submits, persists state without duplicate submission, collects, converts MP3 and updates SQLite', async () => {
    const ttsDir = createTempDir();
    const conn = createDatabase(':memory:');

    try {
      runMigrations(conn.db);
      const now = new Date().toISOString();
      for (const id of ['q-1', 'q-2']) {
        conn.db
          .insert(questions)
          .values({
            id,
            category: 'Histoire',
            difficulty: 'easy',
            textScreen: `Question ${id} ?`,
            textTts: `Question ${id} ?`,
            choicesJson: JSON.stringify(['A', 'B', 'C', 'D']),
            correctIndex: 0,
            ttsFilename: null,
            ttsDurationMs: null,
            tagsJson: '[]',
            createdAt: now,
          })
          .run();
      }

      const pcmBase64 = Buffer.alloc(4800, 1).toString('base64');
      const outputJsonl = [
        JSON.stringify({
          key: 'q-1',
          response: {
            candidates: [
              {
                content: {
                  parts: [
                    { inlineData: { mimeType: 'audio/L16;rate=24000', data: pcmBase64 } },
                  ],
                },
              },
            ],
            usageMetadata: { promptTokenCount: 40, candidatesTokenCount: 120 },
          },
        }),
        JSON.stringify({
          key: 'q-2',
          response: {
            candidates: [
              {
                content: {
                  parts: [
                    { inlineData: { mimeType: 'audio/L16;rate=24000', data: pcmBase64 } },
                  ],
                },
              },
            ],
            usageMetadata: { promptTokenCount: 50, candidatesTokenCount: 150 },
          },
        }),
      ].join('\n');

      const mockFetch = vi.fn<typeof fetch>(async (input) => {
        const url = String(input);
        if (url.includes('/upload/v1beta/files')) {
          return new Response('', {
            status: 200,
            headers: { 'x-goog-upload-url': 'https://example.invalid/upload-session' },
          });
        }
        if (url === 'https://example.invalid/upload-session') {
          return new Response(JSON.stringify({ file: { name: 'files/input-123' } }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (url.includes(':batchGenerateContent')) {
          return new Response(JSON.stringify({ name: 'batches/job-abc' }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (url.endsWith('/batches/job-abc')) {
          return new Response(
            JSON.stringify({
              name: 'batches/job-abc',
              done: true,
              metadata: { state: 'JOB_STATE_SUCCEEDED' },
              response: { responsesFile: 'files/output-456' },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (url.includes('/download/v1beta/files/output-456:download')) {
          return new Response(outputJsonl, { status: 200 });
        }
        throw new Error(`Unexpected fetch URL: ${url}`);
      });

      const submitted = await submitTtsBatches({
        db: conn.db,
        ttsStorageDir: ttsDir,
        apiKey: 'fake-key',
        chunkSize: 10,
        fetchImpl: mockFetch,
        onLog: () => {},
      });

      expect(submitted).toHaveLength(1);
      expect(submitted[0]?.batchName).toBe('batches/job-abc');
      expect(loadBatchState(ttsDir)).toHaveLength(1);

      // Re-submit while pending: must skip already queued questions
      const submittedAgain = await submitTtsBatches({
        db: conn.db,
        ttsStorageDir: ttsDir,
        apiKey: 'fake-key',
        chunkSize: 10,
        fetchImpl: mockFetch,
        onLog: () => {},
      });
      expect(submittedAgain).toHaveLength(0);

      const collected = await collectTtsBatches({
        db: conn.db,
        ttsStorageDir: ttsDir,
        apiKey: 'fake-key',
        concurrency: 2,
        fetchImpl: mockFetch,
        convertWavToMp3Fn: async (wavBuffer, outPath) => {
          expect(wavBuffer.subarray(0, 4).toString('ascii')).toBe('RIFF');
          fs.writeFileSync(outPath, Buffer.from('FAKE_MP3'));
        },
        probeDurationMsFn: async () => 3450,
        onLog: () => {},
      });

      expect(collected.collectedJobs).toBe(1);
      expect(collected.generated).toBe(2);
      expect(collected.failed).toBe(0);
      expect(collected.promptTokens).toBe(90);
      expect(collected.outputTokens).toBe(270);
      expect(collected.estimatedCostUsd).toBeGreaterThan(0);

      const q1 = conn.db.select().from(questions).where(eq(questions.id, 'q-1')).get();
      expect(q1?.ttsFilename).toBe('q-1.mp3');
      expect(q1?.ttsDurationMs).toBe(3450);
      expect(fs.existsSync(path.join(ttsDir, 'q-1.mp3'))).toBe(true);
      expect(loadBatchState(ttsDir)[0]?.localStatus).toBe('COLLECTED');
    } finally {
      conn.close();
    }
  });
});
