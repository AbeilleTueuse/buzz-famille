import type { Stage3DQuality } from './config';
import type { Stage3DBenchmarkReport } from './telemetry';
import type { Stage3DBenchmarkHudState } from './types';

interface Stage3DBenchmarkOverlayProps {
  quality: Stage3DQuality;
  hud: Stage3DBenchmarkHudState | null;
  report: Stage3DBenchmarkReport | null;
  onRestart: () => void;
}

const CHOICE_STYLES = [
  { key: 'A', bg: 'bg-buzz-coral', text: 'text-buzz-navy' },
  { key: 'B', bg: 'bg-buzz-cyan', text: 'text-buzz-navy' },
  { key: 'C', bg: 'bg-buzz-yellow', text: 'text-buzz-navy' },
  { key: 'D', bg: 'bg-buzz-green', text: 'text-buzz-navy' },
] as const;

function getQualityFpsColor(fps: number): string {
  if (fps >= 55) return 'text-buzz-green';
  if (fps >= 40) return 'text-buzz-yellow';
  return 'text-buzz-coral';
}

/**
 * Habillage 2D indépendant de la caméra pendant le benchmark 60 s (?stage3d=1&bench=1).
 * Zéro backdrop-blur, zéro filter: blur(), centre transparent sur la scène 3D.
 */
export function Stage3DBenchmarkOverlay({
  quality,
  hud,
  report,
  onRestart,
}: Stage3DBenchmarkOverlayProps) {
  if (report) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#050A18]/86 p-6">
        <div className="flex w-full max-w-5xl flex-col gap-4 rounded-3xl border-4 border-buzz-yellow bg-[#0B132B] p-7 text-white shadow-cartoon">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <span className="rounded-lg bg-buzz-yellow px-3 py-1 text-xs font-black uppercase text-buzz-navy">
                Benchmark 60 s terminé · {report.quality.toUpperCase()}
              </span>
              <h1 className="cartoon-outline mt-2 text-4xl font-black">
                Bilan Plateau 3D
              </h1>
            </div>
            <button
              type="button"
              onClick={onRestart}
              className="rounded-2xl border-4 border-buzz-navy bg-buzz-green px-6 py-2.5 text-lg font-black text-buzz-navy shadow-cartoon hover:opacity-95"
            >
              Relancer (R)
            </button>
          </div>

          {/* KPI globaux */}
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <div className="rounded-2xl border-2 border-white/15 bg-black/40 p-3.5">
              <div className="text-xs font-bold uppercase text-white/65">FPS moyens</div>
              <div className={`text-3xl font-black tabular-nums ${getQualityFpsColor(report.avgFps)}`}>
                {report.avgFps.toFixed(1)}
              </div>
              <div className="text-xs font-bold tabular-nums text-white/75">
                {report.totalFrames} images
              </div>
            </div>
            <div className="rounded-2xl border-2 border-white/15 bg-black/40 p-3.5">
              <div className="text-xs font-bold uppercase text-white/65">1% lows</div>
              <div className={`text-3xl font-black tabular-nums ${getQualityFpsColor(report.onePercentLowFps)}`}>
                {report.onePercentLowFps.toFixed(1)}
              </div>
              <div className="text-xs font-bold tabular-nums text-white/75">
                &gt;16,7ms: {report.framesOver16Ms} · &gt;33,3ms: {report.framesOver33Ms}
              </div>
            </div>
            <div className="rounded-2xl border-2 border-white/15 bg-black/40 p-3.5">
              <div className="text-xs font-bold uppercase text-white/65">Temps / image</div>
              <div className="text-2xl font-black tabular-nums text-buzz-cyan">
                p95 {report.p95FrameMs.toFixed(1)} ms
              </div>
              <div className="text-xs font-bold tabular-nums text-white/75">
                p50 {report.p50FrameMs.toFixed(1)} · p99 {report.p99FrameMs.toFixed(1)} ms
              </div>
            </div>
            <div className="rounded-2xl border-2 border-white/15 bg-black/40 p-3.5">
              <div className="text-xs font-bold uppercase text-white/65">Géométrie</div>
              <div className="text-2xl font-black tabular-nums text-buzz-yellow">
                {Math.round(report.avgDrawCalls)} draws
              </div>
              <div className="text-xs font-bold tabular-nums text-white/75">
                {Math.round(report.avgTriangles).toLocaleString('fr-FR')} tris (pic{' '}
                {report.peakTriangles.toLocaleString('fr-FR')})
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-white/15 bg-black/35 px-4 py-2 font-mono text-xs text-white/80">
            {report.internalWidth}×{report.internalHeight} (dpr {report.pixelRatio.toFixed(2)}) ·{' '}
            {report.webglVersion} · {report.glRenderer}
          </div>

          {/* Tableau par segment */}
          <div className="overflow-x-auto rounded-2xl border-2 border-white/15 bg-black/35">
            <table className="w-full text-left font-mono text-xs">
              <thead className="border-b border-white/15 text-white/65">
                <tr>
                  <th className="px-3 py-2">Segment</th>
                  <th className="px-3 py-2 text-right">FPS moy</th>
                  <th className="px-3 py-2 text-right">1% low</th>
                  <th className="px-3 py-2 text-right">p95 ms</th>
                  <th className="px-3 py-2 text-right">p99 ms</th>
                  <th className="px-3 py-2 text-right">Draws (pic)</th>
                  <th className="px-3 py-2 text-right">Tris (pic)</th>
                </tr>
              </thead>
              <tbody>
                {report.segments.map((seg) => (
                  <tr key={seg.id} className="border-b border-white/10 last:border-b-0">
                    <td className="px-3 py-2 font-sans font-bold text-white">{seg.label}</td>
                    <td className={`px-3 py-2 text-right font-bold tabular-nums ${getQualityFpsColor(seg.avgFps)}`}>
                      {seg.avgFps.toFixed(1)}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {seg.onePercentLowFps.toFixed(1)}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {seg.p95FrameMs.toFixed(1)}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {seg.p99FrameMs.toFixed(1)}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {Math.round(seg.avgDrawCalls)} ({seg.peakDrawCalls})
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {Math.round(seg.avgTriangles).toLocaleString('fr-FR')} (
                      {seg.peakTriangles.toLocaleString('fr-FR')})
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  if (!hud) {
    return null;
  }

  const progressPct = Math.min(100, Math.round((hud.elapsedSec / hud.durationSec) * 100));
  const sortedPlayers = [...hud.players].sort((a, b) => a.rank - b.rank);
  const showQuestionUi = hud.mode === 'question' || hud.mode === 'reveal';

  return (
    <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between p-5 md:px-10 md:py-5">
      {/* Barre supérieure benchmark compacte */}
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 rounded-2xl border-2 border-buzz-yellow bg-[#050A18]/86 px-4 py-1.5 text-white">
            <span className="rounded bg-buzz-yellow px-2 py-0.5 text-xs font-black uppercase text-buzz-navy">
              BENCH 60S · {quality.toUpperCase()}
            </span>
            <span className="text-sm font-black text-white">{hud.segmentLabel}</span>
          </div>

          <div className="flex items-center gap-3 rounded-2xl border-2 border-white/20 bg-[#050A18]/86 px-4 py-1.5 font-mono text-sm font-black tabular-nums text-buzz-cyan">
            <span>
              {hud.elapsedSec.toFixed(1)}s / {hud.durationSec.toFixed(0)}s
            </span>
          </div>
        </div>

        <div className="h-2 w-full overflow-hidden rounded-full bg-black/60">
          <div
            className="h-full origin-left bg-buzz-yellow"
            style={{ transform: `scaleX(${(progressPct / 100).toFixed(3)})` }}
          />
        </div>

        {/* Bandeau question 2D indépendant de la caméra (16s -> 38s) */}
        {showQuestionUi && (
          <div className="mt-1 flex items-center justify-between gap-5 rounded-3xl border-4 border-buzz-navy bg-[#0B132B]/94 px-6 py-3.5 text-white shadow-cartoon">
            <div className="min-w-0">
              <div className="mb-1 flex items-center gap-2 text-xs font-black uppercase">
                <span className="rounded bg-buzz-cyan px-2.5 py-0.5 text-buzz-navy">
                  {hud.mode === 'reveal' ? 'RÉVÉLATION' : 'RAPID-O-BUZZER'}
                </span>
                <span className="rounded bg-black/40 px-2.5 py-0.5 text-buzz-yellow">
                  {hud.questionCategory}
                </span>
              </div>
              <h2 className="text-2xl font-black leading-tight lg:text-3xl">{hud.questionText}</h2>
            </div>
            <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full border-4 border-buzz-yellow bg-black/50 font-mono text-2xl font-black tabular-nums text-buzz-yellow">
              {hud.mode === 'reveal' ? '✓' : Math.ceil(hud.timerRatio * 12)}
            </div>
          </div>
        )}

        {/* Bandeau entartage 2D (38s -> 52s) */}
        {hud.mode === 'pie' && hud.pieBanner && (
          <div className="mt-1 self-center rounded-3xl border-4 border-pink-400 bg-[#0B132B]/94 px-8 py-2.5 text-center shadow-cartoon">
            <div className="text-xs font-black uppercase text-pink-300">
              🥧 L&apos;ENTARTAGE · {hud.pieBanner.actorName} → {hud.pieBanner.targetName}
            </div>
            <div className="text-2xl font-black text-white lg:text-3xl">
              {hud.pieBanner.statusText}
            </div>
          </div>
        )}
      </div>

      {/* Habillage latéral 2D pendant la question (centre 100 % ouvert sur le plateau 3D) */}
      {showQuestionUi && (
        <div className="my-auto grid grid-cols-[minmax(0,30%)_minmax(0,44%)_minmax(0,26%)] items-center gap-4 py-3">
          {/* 4 choix aux couleurs Buzz exactes */}
          <div className="flex flex-col gap-3">
            {hud.choices.map((choice, idx) => {
              const style = CHOICE_STYLES[idx] ?? CHOICE_STYLES[0];
              const isCorrect = hud.mode === 'reveal' && idx === hud.correctIndex;
              return (
                <div
                  key={style.key}
                  className={`flex items-center gap-3 rounded-3xl border-4 px-5 py-3 ring-2 ring-inset ring-white/30 shadow-cartoon ${style.bg} ${style.text} ${
                    isCorrect
                      ? 'border-white'
                      : hud.mode === 'reveal'
                        ? 'border-buzz-navy opacity-45'
                        : 'border-buzz-navy'
                  }`}
                >
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-buzz-navy text-sm font-black text-white">
                    {style.key}
                  </span>
                  <span className="flex-1 text-xl font-black lg:text-2xl">{choice}</span>
                  {isCorrect && (
                    <span className="rounded-lg bg-buzz-navy px-2.5 py-0.5 text-sm font-black text-buzz-green">
                      ✓
                    </span>
                  )}
                </div>
              );
            })}
          </div>

          {/* Couloir central totalement libre sur la scène 3D */}
          <div />

          {/* Classement 2D indépendant de la caméra */}
          <div className="flex flex-col gap-2.5">
            {sortedPlayers.map((p) => (
              <div
                key={p.playerId}
                className="flex items-center gap-3 rounded-2xl border-4 border-buzz-navy bg-[#0B132B]/92 px-3.5 py-2 text-white shadow-cartoon"
              >
                <span className="rounded-lg bg-buzz-yellow px-2 py-0.5 text-xs font-black tabular-nums text-buzz-navy">
                  #{p.rank}
                </span>
                <span
                  className="h-3.5 w-3.5 shrink-0 rounded-full border border-white/50"
                  style={{ backgroundColor: p.podiumColor }}
                />
                <span className="min-w-0 flex-1 truncate text-lg font-black">{p.name}</span>
                {hud.mode === 'reveal' ? (
                  <span
                    className={`rounded-lg px-2 py-0.5 text-xs font-black tabular-nums ${
                      p.isCorrect ? 'bg-buzz-green text-buzz-navy' : 'bg-buzz-coral text-white'
                    }`}
                  >
                    {p.isCorrect ? `+${p.pointsDelta}` : '✗'}
                  </span>
                ) : p.hasAnswered ? (
                  <span className="rounded-lg bg-buzz-cyan px-2 py-0.5 text-xs font-black text-buzz-navy">
                    ⚡
                  </span>
                ) : null}
                <span className="font-mono text-lg font-black tabular-nums text-buzz-yellow">
                  {p.score}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Barre inférieure vies pendant l'entartage */}
      {hud.mode === 'pie' ? (
        <div className="flex items-center justify-center gap-3 pb-1">
          {hud.players.map((p) => (
            <div
              key={p.playerId}
              className={`flex items-center gap-2 rounded-2xl border-2 border-buzz-navy bg-[#0B132B]/92 px-4 py-1.5 text-white ${
                p.eliminated ? 'opacity-50' : ''
              }`}
            >
              <span
                className="h-3 w-3 rounded-full"
                style={{ backgroundColor: p.podiumColor }}
              />
              <span className="font-black">{p.name}</span>
              <span className="text-sm font-black">
                {p.eliminated ? '💀 OUT' : '❤️'.repeat(p.lives)}
              </span>
            </div>
          ))}
        </div>
      ) : (
        <div />
      )}
    </div>
  );
}
