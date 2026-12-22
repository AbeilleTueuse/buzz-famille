import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDatabase, runMigrations, type DatabaseConnection } from '../db/index.js';
import { questions } from '../db/schema.js';
import { seedQuestions } from '../db/seed.js';
import {
  callGeminiTtsApi,
  generateTtsForQuestions,
  HOST_TTS_STYLE,
  wrapPcmAsWav,
} from '../tts/generator.js';

describe('Gemini TTS generator', () => {
  let connection: DatabaseConnection;
  let tempDir: string;

  beforeEach(() => {
    connection = createDatabase(':memory:');
    runMigrations(connection.db);
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'buzz-tts-test-'));

    seedQuestions(connection.db, [
      {
        id: 'q-t1',
        category: 'Sciences',
        difficulty: 'easy',
        text_screen: 'Question test 1 ?',
        text_tts: 'Question test un ?',
        choices: ['A', 'B', 'C', 'D'],
        correct_index: 0,
        tts_filename: null,
        tags: [],
      },
      {
        id: 'q-t2',
        category: 'Histoire',
        difficulty: 'easy',
        text_screen: 'Question test 2 ?',
        text_tts: 'Question test deux ?',
        choices: ['A', 'B', 'C', 'D'],
        correct_index: 1,
        tts_filename: null,
        tags: [],
      },
    ]);
  });

  afterEach(() => {
    connection.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('skips already existing non-empty MP3 files (idempotence) and respects --limit and --force', async () => {
    // Pre-create q-t1.mp3
    fs.writeFileSync(path.join(tempDir, 'q-t1.mp3'), Buffer.from('existing-mp3-bytes'));

    const synthesizeFn = vi.fn(async () => ({
      wavBuffer: wrapPcmAsWav(Buffer.alloc(100)),
      promptTokens: 10,
      outputTokens: 50,
    }));
    const convertWavToMp3Fn = vi.fn(async (_wav: Buffer, outputPath: string) => {
      fs.writeFileSync(outputPath, Buffer.from('generated-mp3-bytes'));
    });
    const probeDurationMsFn = vi.fn(async () => 2500);

    const summary1 = await generateTtsForQuestions({
      db: connection.db,
      ttsStorageDir: tempDir,
      apiKey: 'fake-key-for-unit-test',
      delayBetweenCallsMs: 0,
      synthesizeFn,
      convertWavToMp3Fn,
      probeDurationMsFn,
      onLog: () => {},
    });

    expect(summary1.skipped).toBe(1);
    expect(summary1.generated).toBe(1);
    expect(summary1.failed).toBe(0);
    expect(synthesizeFn).toHaveBeenCalledTimes(1);
    expect(synthesizeFn).toHaveBeenCalledWith('Question test deux ?', 'q-t2');

    const row1 = connection.db.select().from(questions).where(eq(questions.id, 'q-t1')).get();
    const row2 = connection.db.select().from(questions).where(eq(questions.id, 'q-t2')).get();
    expect(row1?.ttsFilename).toBe('q-t1.mp3');
    expect(row1?.ttsDurationMs).toBe(2500);
    expect(row2?.ttsFilename).toBe('q-t2.mp3');
    expect(row2?.ttsDurationMs).toBe(2500);

    // Second pass without force skips everything
    const summary2 = await generateTtsForQuestions({
      db: connection.db,
      ttsStorageDir: tempDir,
      apiKey: 'fake-key-for-unit-test',
      delayBetweenCallsMs: 0,
      synthesizeFn,
      convertWavToMp3Fn,
      probeDurationMsFn,
      onLog: () => {},
    });
    expect(summary2.skipped).toBe(2);
    expect(summary2.generated).toBe(0);
    expect(synthesizeFn).toHaveBeenCalledTimes(1);

    // Force + limit 1 regenerates exactly 1 question
    const summary3 = await generateTtsForQuestions({
      db: connection.db,
      ttsStorageDir: tempDir,
      apiKey: 'fake-key-for-unit-test',
      force: true,
      limit: 1,
      delayBetweenCallsMs: 0,
      synthesizeFn,
      convertWavToMp3Fn,
      probeDurationMsFn,
      onLog: () => {},
    });
    expect(summary3.generated).toBe(1);
    expect(synthesizeFn).toHaveBeenCalledTimes(2);
  });

  it('places style inside speech_metadata and retries with backoff on HTTP 429', async () => {
    const fakeWav = wrapPcmAsWav(Buffer.alloc(64));
    let callCount = 0;
    let capturedBody = '';

    const mockFetch = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      callCount += 1;
      capturedBody = String(init?.body ?? '');
      if (callCount === 1) {
        return new Response(JSON.stringify({ error: { status: 'RESOURCE_EXHAUSTED' } }), {
          status: 429,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    inlineData: {
                      mimeType: 'audio/wav',
                      data: fakeWav.toString('base64'),
                    },
                  },
                ],
              },
            },
          ],
          usageMetadata: {
            promptTokenCount: 12,
            candidatesTokenCount: 60,
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });

    const sleepFn = vi.fn(async () => {});
    const result = await callGeminiTtsApi({
      apiKey: 'fake-key',
      model: 'gemini-3.8-flash-lite-tts',
      voice: 'fr-fr-podcaster-2',
      style: HOST_TTS_STYLE,
      textTts: 'Quelle est la capitale de la France ?',
      fetchImpl: mockFetch,
      sleepFn,
      onLog: () => {},
    });

    expect(callCount).toBe(2);
    expect(sleepFn).toHaveBeenCalledTimes(1);
    expect(result.promptTokens).toBe(12);
    expect(result.outputTokens).toBe(60);

    const parsedBody = JSON.parse(capturedBody) as {
      contents: Array<{ parts: Array<{ text: string; speech_metadata?: { style?: string } }> }>;
    };
    const part = parsedBody.contents[0]?.parts[0];
    expect(part?.text).toBe('Quelle est la capitale de la France ?');
    expect(part?.speech_metadata?.style).toBe(HOST_TTS_STYLE);
  });
});
