import { useEffect, useLayoutEffect, useRef, type CSSProperties } from 'react';
import { formatFrenchTypography, type GameStateSnapshot } from '@buzz/shared';
import { compareStandings } from '../stage3d/roundFacts';
import { countedScore, ease, progressAt } from '../stage3d/sequence';
import { audioEngine } from '../lib/audio';
import { getTvRoundStageConfig } from '../stages/registry';
import { CharacterAvatar } from './CharacterAvatar';
import { RickHost } from './RickHost';
import { FitText } from './TvChoice';
import './broadcast.css';

interface Props {
  snapshot: GameStateSnapshot;
  live3D: boolean;
  muted: boolean;
  speaking: (active: boolean) => void;
}

export function Broadcast({ snapshot, live3D, speaking, muted }: Props) {
  const root = useRef<HTMLDivElement>(null);
  const intro = snapshot.phase === 'ROUND_INTRO';
  const cfg = getTvRoundStageConfig(snapshot.currentRound?.id);
  const order = [...snapshot.players].sort(compareStandings);
  const leader = order[0];
  const tied = order[1]?.rank === 1;
  const latest = useRef(snapshot);
  const paused = snapshot.hostControls.paused;
  const key = snapshot.phaseStartedAt;
  const variant = snapshot.stageSequence?.variant;
  const line =
    cfg.introHostLines[
      (snapshot.roundIndex + order.length) % Math.max(1, cfg.introHostLines.length)
    ] ?? cfg.introTagline;
  useLayoutEffect(() => {
    latest.current = snapshot;
  }, [snapshot]);
  useLayoutEffect(() => {
    const node = root.current;
    if (!node) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const first = latest.current;
    const rows = Array.from(node.querySelectorAll<HTMLElement>('[data-player]'));
    const previous = [...first.players].sort(
      (a, b) => a.previousRank - b.previousRank || a.seatIndex - b.seatIndex,
    );
    const cards = rows.map((row, i) => {
      const player = first.players.find((p) => p.playerId === row.dataset.player)!;
      return {
        row,
        player,
        gain: row.querySelector('[data-gain]'),
        rank: row.querySelector('b')!,
        delta: previous.indexOf(player) - i,
      };
    });
    const titles = node.querySelectorAll<HTMLElement>('.show-title,.show-tag,.show-rules');
    const wipe = node.querySelector<HTMLElement>('.show-wipe')!;
    const heroBanner = node.querySelector<HTMLElement>('.show-hero');
    const bar = node.querySelector<HTMLElement>('.show-progress')!;
    let frame = 0,
      anchor = performance.now(),
      last = first,
      previousT = -1;
    const caption = node.querySelector<HTMLElement>('.show-caption');
    const tick = () => {
      const s = latest.current;
      if (s !== last) {
        last = s;
        anchor = performance.now();
      }
      const t = progressAt(s, s.serverTimestamp + performance.now() - anchor);
      const p = reduced ? 1 : t;
      const holding = s.hostControls.paused;
      if (!holding && previousT >= 0 && t - previousT < 0.12 && !intro) {
        if (previousT < 0.14 && t >= 0.14) audioEngine.playScoreTick();
        if (previousT < 0.39 && t >= 0.39 && variant !== 'steady') audioEngine.playRankWhoosh();
        if (previousT < 0.61 && t >= 0.61 && variant === 'turnaround' && !tied)
          audioEngine.playNewLeader();
      }
      previousT = t;
      if (caption) {
        const elapsed =
          t * (s.stageSequence?.durationMs ?? 0) - (s.stageSequence?.cueOffsetMs ?? 0);
        caption.hidden = elapsed < 0 || elapsed > (s.hostAudioCue?.totalDurationMs ?? 0) + 300;
      }
      bar.style.transform = 'scaleX(' + t + ')';
      wipe.style.transform =
        'translate3d(' + (-130 + 270 * ease(p, 0, 0.115)) + '%,0,0) skewX(-17deg)';
      if (intro && !reduced) {
        const exit = ease(t, 0.81, 0.97);
        if (t > 0.8)
          for (const panel of titles) {
            panel.style.animationName = 'none';
            panel.style.opacity = String(1 - exit);
          }
        if (t > 0.8)
          wipe.style.transform =
            'translate3d(' + (-130 + 270 * ease(t, 0.81, 1)) + '%,0,0) skewX(-17deg)';
      }
      if (heroBanner) heroBanner.style.opacity = String(ease(p, 0.6, 0.7));
      node.classList.toggle('revealed', p >= 0.6);
      const shift = ease(p, 0.38, 0.55);
      for (const { row, player, gain, rank, delta } of cards) {
        const lift = delta > 0 ? Math.sin(shift * Math.PI) * -65 : 0;
        row.style.transform = 'translate3d(' + (1 - shift) * delta * 100 + '%,' + lift + '%,0)';
        if (gain) {
          const earned = countedScore(player, p) - player.previousScore;
          const value = earned > 0 ? '+' + earned : earned < 0 ? String(earned) : '—';
          if (gain.textContent !== value) gain.textContent = value;
        }
        const place = '#' + (shift < 0.5 ? player.previousRank : player.rank);
        if (rank.textContent !== place) rank.textContent = place;
      }
      frame = requestAnimationFrame(tick);
    };
    tick();
    return () => {
      cancelAnimationFrame(frame);
    };
  }, [key, intro, variant, tied, live3D]);
  const cueId = snapshot.hostAudioCue?.id;
  useEffect(() => {
    if (intro || paused || muted) return;
    const s = latest.current,
      c = s.hostAudioCue;
    if (!c?.clips.length) return;
    const delay =
      (s.stageSequence?.cueOffsetMs ?? 0) -
      progressAt(s, s.serverTimestamp) * (s.stageSequence?.durationMs ?? 0);
    if (-delay >= c.totalDurationMs) return;
    const stop = () => speaking(false);
    const handle = window.setTimeout(
      () =>
        audioEngine.playHostSequence(
          c.clips,
          {
            onStart: () => speaking(true),
            onEnd: stop,
            onUnavailable: stop,
            onAutoplayBlocked: stop,
          },
          Math.max(0, -delay),
        ),
      Math.max(0, delay),
    );
    return () => {
      clearTimeout(handle);
      audioEngine.stopTts();
      stop();
    };
  }, [intro, paused, muted, key, speaking, cueId]);
  const style = {
    '--show-color': intro ? cfg.introAccentHex : '#ffcf52',
    '--players': order.length,
    animationPlayState: paused ? 'paused' : 'running',
  } as CSSProperties;
  return (
    <div ref={root} style={style} className="broadcast">
      <div className="show-wipe" />
      <div className="show-tag">
        Manche {snapshot.roundIndex + 1} / {snapshot.totalRounds} <i />{' '}
        {intro ? 'À vous de jouer' : 'Classement'}
      </div>
      {intro ? (
        <>
          {!live3D && (
            <div className="show-host">
              <RickHost mood="speaking" speaking={!paused} size={230} showDesk />
            </div>
          )}
          <div className="show-title">
            <span>{cfg.introIcon}</span>
            <h1>{formatFrenchTypography(snapshot.currentRound?.name ?? '')}</h1>
          </div>
          <div className="show-rules">
            <p>{formatFrenchTypography(line)}</p>
            <div>
              {cfg.introRulesPills.map((rule) => (
                <span key={rule}>{formatFrenchTypography(rule)}</span>
              ))}
              {cfg.showSpeedLadder &&
                cfg.speedTierPoints?.slice(0, 3).map((pts, i) => (
                  <span key={i}>
                    #{i + 1} · {pts}
                  </span>
                ))}
            </div>
          </div>
        </>
      ) : (
        <>
          {leader && (
            <div className="show-hero">
              <small>
                {tied ? 'En tête' : leader.previousRank > 1 ? 'Nouveau leader' : 'En tête'}
              </small>
              <FitText
                className="h-[6vh] justify-end text-[5vh] font-black"
                text={
                  tied
                    ? order
                        .filter((p) => p.rank === 1)
                        .map((p) => p.name)
                        .join(' · ')
                    : leader.name
                }
              />
            </div>
          )}
          {snapshot.hostAudioCue && (
            <div className="show-caption">
              {formatFrenchTypography(snapshot.hostAudioCue.textScreen)}
            </div>
          )}
          <div className={'show-standings' + (live3D ? '' : ' flat')}>
            {order.map((p) => {
              const change = p.score - p.previousScore;
              const bonus =
                snapshot.roundState?.kind === 'pie-fight'
                  ? snapshot.roundState.players.find((a) => a.playerId === p.playerId)
                      ?.placementBonus
                  : null;
              return (
                <div
                  key={p.playerId}
                  data-player={p.playerId}
                  className="show-slot"
                  style={{ zIndex: p.previousRank - p.rank + 10 }}
                >
                  {!live3D && (
                    <CharacterAvatar
                      avatarId={p.avatarId}
                      pose={p.rank === 1 ? 'happy' : p.pose}
                      size={order.length > 5 ? 104 : 156}
                      animated={!paused}
                    />
                  )}
                  <div
                    className={'show-strip' + (p.rank === 1 ? ' first' : '')}
                    style={{ '--team': p.podiumColor } as CSSProperties}
                  >
                    <b />
                    <FitText
                      text={p.name}
                      className="h-[4vh] justify-center text-[3vh] font-black"
                    />
                    <strong>{p.score}</strong>
                    <small data-gain={bonus == null ? '' : undefined}>
                      {bonus != null
                        ? 'Prime +' + bonus
                        : change > 0
                          ? '+' + change
                          : change || '—'}
                    </small>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
      <div className="show-progress" />
    </div>
  );
}
