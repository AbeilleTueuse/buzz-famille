import {
  getCharacterGender,
  type CharacterGender,
  type HostAudioClip,
  type HostAudioCue,
  type HostLineEntry,
  type HostLinesCatalog,
  type HostNameTone,
  type PlayerInGame,
  type PlayerProfile,
} from '@buzz/shared';
import type { ResolvedAudioClip } from '../tts/host-tts.js';
import type { HostReactionInput } from './host-reactions.js';

export interface HostAudioLookup {
  getCatalog(): HostLinesCatalog;
  getLineClip(lineId: string): ResolvedAudioClip | null;
  getNameClip(playerName: string, tone: HostNameTone): ResolvedAudioClip | null;
}

export interface TargetPlayerRef {
  id: string;
  name: string;
  gender?: CharacterGender;
}

export interface PlayerIntroCommentary {
  cue: HostAudioCue;
  archetypeLabel: string;
  statHighlights: string[];
}

export interface RevealCommentaryInput
  extends Omit<HostReactionInput, 'fastestCorrectPlayer' | 'brokenStreakPlayer'> {
  fastestCorrectPlayer: {
    playerId: string;
    name: string;
    responseTimeMs: number;
    gender?: CharacterGender;
  } | null;
  brokenStreakPlayer: {
    playerId: string;
    name: string;
    previousStreak: number;
    gender?: CharacterGender;
  } | null;
  newLeaderGender?: CharacterGender;
  eliminatedGender?: CharacterGender;
  hotStreakPlayer?: {
    playerId: string;
    name: string;
    streak: number;
    gender?: CharacterGender;
  } | null;
  highStakesOutcome?: {
    kind: 'high_stakes_win' | 'high_stakes_fail';
    playerId: string;
    name: string;
    gender?: CharacterGender;
  } | null;
  bombExplodedPlayer?: {
    playerId: string;
    name: string;
    gender?: CharacterGender;
  } | null;
  questionNumber?: number;
}

const DEFAULT_GAP_PREFIX_MS = 120;
const DEFAULT_GAP_SUFFIX_MS = 140;

export function normalizeCategorySlug(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function formatNamePrefix(name: string, tone: HostNameTone | null): string {
  if (tone === 'question') {
    return `${name} ? `;
  }
  if (tone === 'tease') {
    return `${name}… `;
  }
  return `${name} ! `;
}

function formatScreenTextWithName(
  line: HostLineEntry,
  targetPlayer: TargetPlayerRef | null,
): string {
  if (!targetPlayer) {
    return line.textScreen;
  }
  if (line.nameSlot === 'prefix') {
    return `${formatNamePrefix(targetPlayer.name, line.nameTone)}${line.textScreen}`;
  }
  if (line.nameSlot === 'suffix') {
    const trimmed = line.textScreen.trim();
    if (trimmed.endsWith('…') || trimmed.endsWith('...')) {
      return `${trimmed} ${targetPlayer.name} !`;
    }
    return `${trimmed} ${targetPlayer.name} !`;
  }
  return line.textScreen;
}

export function classifyPlayerIntroArchetype(
  profile: PlayerProfile,
  isReigningChampion: boolean,
  gender: CharacterGender = 'any',
): { context: string; archetypeLabel: string; statHighlights: string[] } {
  const s = profile.stats;
  const accuracy = s.totalAnswers > 0 ? s.correctAnswers / s.totalAnswers : 0;
  const accuracyPct = Math.round(accuracy * 100);
  const avgSec =
    s.avgResponseTimeMs > 0 ? (s.avgResponseTimeMs / 1000).toFixed(1).replace('.', ',') : null;

  const statHighlights: string[] = [];
  if (s.gamesPlayed === 0) {
    statHighlights.push('Première partie');
  } else {
    statHighlights.push(`${s.gamesPlayed} partie${s.gamesPlayed > 1 ? 's' : ''}`);
    if (s.wins > 0) {
      statHighlights.push(`${s.wins} victoire${s.wins > 1 ? 's' : ''}`);
    } else {
      statHighlights.push('0 victoire');
    }
    if (s.totalAnswers >= 5) {
      statHighlights.push(`${accuracyPct} % de précision`);
    } else if (avgSec) {
      statHighlights.push(`${avgSec} s moy.`);
    }
  }

  if (isReigningChampion) {
    return {
      context: 'intro.reigning_champion',
      archetypeLabel: gender === 'f' ? 'Championne en titre' : 'Champion en titre',
      statHighlights,
    };
  }

  if (s.gamesPlayed === 0) {
    return {
      context: 'intro.rookie',
      archetypeLabel: 'Nouvelle recrue',
      statHighlights,
    };
  }

  if (s.gamesPlayed >= 3 && (s.wins === 0 || s.wins / s.gamesPlayed < 0.12)) {
    return {
      context: 'intro.frequent_loser',
      archetypeLabel: gender === 'f' ? 'Abonnée au bas du tableau' : 'Abonné au bas du tableau',
      statHighlights,
    };
  }

  if (s.totalAnswers >= 10 && accuracy < 0.45) {
    return {
      context: 'intro.low_accuracy',
      archetypeLabel: 'Spécialiste du pif',
      statHighlights,
    };
  }

  if (s.attacksReceived >= 4 && s.attacksReceived >= s.attacksSent + 2) {
    return {
      context: 'intro.punching_bag',
      archetypeLabel: 'Cible préférée',
      statHighlights: [...statHighlights.slice(0, 2), `${s.attacksReceived} attaques reçues`],
    };
  }

  if (s.attacksSent >= 4 && s.attacksSent >= s.attacksReceived + 2) {
    return {
      context: 'intro.troublemaker',
      archetypeLabel: gender === 'f' ? 'Reine des coups bas' : 'Roi des coups bas',
      statHighlights: [...statHighlights.slice(0, 2), `${s.attacksSent} attaques envoyées`],
    };
  }

  if (s.totalAnswers >= 10 && accuracy >= 0.72) {
    return {
      context: 'intro.sharpshooter',
      archetypeLabel: 'Encyclopédie vivante',
      statHighlights,
    };
  }

  if (s.totalAnswers >= 8 && s.avgResponseTimeMs > 0 && s.avgResponseTimeMs <= 3200) {
    return {
      context: 'intro.speed_demon',
      archetypeLabel: 'Gâchette éclair',
      statHighlights: [...statHighlights.slice(0, 2), `${avgSec ?? '2,0'} s moy.`],
    };
  }

  if (s.totalAnswers >= 8 && s.avgResponseTimeMs >= 7500) {
    return {
      context: 'intro.slow_poke',
      archetypeLabel: 'Force tranquille',
      statHighlights: [...statHighlights.slice(0, 2), `${avgSec ?? '8,0'} s moy.`],
    };
  }

  if (s.gamesPlayed >= 2 && s.wins === 0) {
    return {
      context: 'intro.underdog',
      archetypeLabel: 'Outsider',
      statHighlights,
    };
  }

  if (s.gamesPlayed >= 6) {
    return {
      context: 'intro.veteran',
      archetypeLabel: 'Pilier du studio',
      statHighlights,
    };
  }

  return {
    context: 'intro.balanced',
    archetypeLabel: 'Challenger',
    statHighlights,
  };
}

export class HostCommentaryDirector {
  private readonly library: HostAudioLookup;
  private readonly linesByContext = new Map<string, HostLineEntry[]>();
  private readonly shuffleBags = new Map<string, string[]>();
  private cueSequence = 0;
  private questionsSinceGenericSpeak = 0;

  constructor(library: HostAudioLookup) {
    this.library = library;
    const catalog = library.getCatalog();
    for (const line of catalog.lines) {
      const bucket = this.linesByContext.get(line.context);
      if (bucket) {
        bucket.push(line);
      } else {
        this.linesByContext.set(line.context, [line]);
      }
    }
  }

  resetMatchMemory(): void {
    this.questionsSinceGenericSpeak = 0;
  }

  resolveThemeContext(broadCategory: string | null): string {
    if (!broadCategory) {
      return 'theme.generic';
    }
    const slug = normalizeCategorySlug(broadCategory);
    const candidate = `theme.${slug}`;
    if (this.linesByContext.has(candidate)) {
      return candidate;
    }
    return 'theme.generic';
  }

  private drawFromBag(bagKey: string, candidates: readonly HostLineEntry[]): HostLineEntry | null {
    if (candidates.length === 0) {
      return null;
    }
    const validIds = new Set(candidates.map((c) => c.id));
    let bag = this.shuffleBags.get(bagKey)?.filter((id) => validIds.has(id)) ?? [];

    if (bag.length === 0) {
      bag = candidates.map((c) => c.id);
      for (let i = bag.length - 1; i > 0; i -= 1) {
        const j = Math.floor(Math.random() * (i + 1));
        const a = bag[i];
        const b = bag[j];
        if (a !== undefined && b !== undefined) {
          bag[i] = b;
          bag[j] = a;
        }
      }
    }

    const pickedId = bag.pop();
    this.shuffleBags.set(bagKey, bag);
    return candidates.find((c) => c.id === pickedId) ?? candidates[0] ?? null;
  }

  pickCue(context: string, targetPlayer: TargetPlayerRef | null = null): HostAudioCue | null {
    const allCandidates = this.linesByContext.get(context);
    if (!allCandidates || allCandidates.length === 0) {
      return null;
    }

    const targetGender: CharacterGender = targetPlayer?.gender ?? 'any';
    const genderFiltered = allCandidates.filter((line) => {
      const lineGender = line.gender ?? 'any';
      if (targetGender === 'm') return lineGender === 'any' || lineGender === 'm';
      if (targetGender === 'f') return lineGender === 'any' || lineGender === 'f';
      return lineGender === 'any';
    });
    const genderPool = genderFiltered.length > 0 ? genderFiltered : allCandidates;

    let eligible: HostLineEntry[] = [];
    let useName = false;

    if (targetPlayer) {
      const namedWithAudio = genderPool.filter(
        (line) =>
          line.nameSlot !== 'none' &&
          line.nameTone !== null &&
          this.library.getNameClip(targetPlayer.name, line.nameTone) !== null,
      );
      if (namedWithAudio.length > 0) {
        eligible = namedWithAudio;
        useName = true;
      }
    }

    if (eligible.length === 0) {
      const genericOnly = genderPool.filter((line) => line.nameSlot === 'none');
      eligible = genericOnly.length > 0 ? genericOnly : genderPool;
    }

    const bagKey = `${context}:${targetGender}:${useName ? 'named' : 'generic'}`;
    const line = this.drawFromBag(bagKey, eligible);
    if (!line) {
      return null;
    }

    const lineClip = this.library.getLineClip(line.id);
    const nameClip =
      useName && targetPlayer && line.nameTone
        ? this.library.getNameClip(targetPlayer.name, line.nameTone)
        : null;

    const clips: HostAudioClip[] = [];
    if (lineClip) {
      if (line.nameSlot === 'prefix' && nameClip) {
        clips.push({
          url: nameClip.url,
          durationMs: nameClip.durationMs,
          gapAfterMs: DEFAULT_GAP_PREFIX_MS,
        });
        clips.push({
          url: lineClip.url,
          durationMs: lineClip.durationMs,
          gapAfterMs: 0,
        });
      } else if (line.nameSlot === 'suffix' && nameClip) {
        clips.push({
          url: lineClip.url,
          durationMs: lineClip.durationMs,
          gapAfterMs: DEFAULT_GAP_SUFFIX_MS,
        });
        clips.push({
          url: nameClip.url,
          durationMs: nameClip.durationMs,
          gapAfterMs: 0,
        });
      } else {
        clips.push({
          url: lineClip.url,
          durationMs: lineClip.durationMs,
          gapAfterMs: 0,
        });
      }
    }

    const totalDurationMs = clips.reduce((acc, clip, idx) => {
      const gap = idx < clips.length - 1 ? clip.gapAfterMs : 0;
      return acc + clip.durationMs + gap;
    }, 0);

    this.cueSequence += 1;
    const textScreen = formatScreenTextWithName(line, targetPlayer);

    return {
      id: `cue-${this.cueSequence}-${line.id}`,
      lineId: line.id,
      mood: line.mood,
      textScreen,
      targetPlayerId: targetPlayer?.id ?? null,
      clips,
      totalDurationMs,
    };
  }

  buildWelcomeCue(): HostAudioCue | null {
    return this.pickCue('game.welcome', null);
  }

  buildPlayerIntroCue(
    profile: PlayerProfile,
    isReigningChampion: boolean,
    avatarIdOverride?: string | null,
  ): PlayerIntroCommentary | null {
    const gender = getCharacterGender(avatarIdOverride ?? profile.avatarId);
    const classified = classifyPlayerIntroArchetype(profile, isReigningChampion, gender);
    const cue = this.pickCue(classified.context, {
      id: profile.id,
      name: profile.name,
      gender,
    });
    if (!cue) {
      return null;
    }
    return {
      cue,
      archetypeLabel: classified.archetypeLabel,
      statHighlights: classified.statHighlights,
    };
  }

  buildThemeCue(
    broadCategory: string | null,
    chooserPlayer: TargetPlayerRef | null,
  ): HostAudioCue | null {
    const context = this.resolveThemeContext(broadCategory);
    return this.pickCue(context, chooserPlayer);
  }

  buildActionCue(
    kind:
      | 'pie_hit'
      | 'pie_self_hit'
      | 'point_steal'
      | 'bomb_explode'
      | 'high_stakes_win'
      | 'high_stakes_fail'
      | 'eliminated',
    targetPlayer: TargetPlayerRef | null,
  ): HostAudioCue | null {
    return this.pickCue(`round.${kind}`, targetPlayer);
  }

  buildRevealCue(input: RevealCommentaryInput): HostAudioCue | null {
    if (input.sprintWinnerName && input.newLeaderId) {
      this.questionsSinceGenericSpeak = 0;
      return this.pickCue('podium.winner', {
        id: input.newLeaderId,
        name: input.sprintWinnerName,
        gender: input.newLeaderGender,
      });
    }

    if (input.bombExplodedPlayer) {
      this.questionsSinceGenericSpeak = 0;
      return this.pickCue('round.bomb_explode', {
        id: input.bombExplodedPlayer.playerId,
        name: input.bombExplodedPlayer.name,
        gender: input.bombExplodedPlayer.gender,
      });
    }

    if (input.eliminatedNames && input.eliminatedNames.length > 0) {
      this.questionsSinceGenericSpeak = 0;
      const target =
        input.eliminatedNames.length === 1 && input.eliminatedNames[0]
          ? {
              id: input.newLeaderId ?? 'eliminated',
              name: input.eliminatedNames[0],
              gender: input.eliminatedGender,
            }
          : null;
      return this.pickCue('round.eliminated', target);
    }

    if (input.highStakesOutcome) {
      this.questionsSinceGenericSpeak = 0;
      return this.pickCue(`round.${input.highStakesOutcome.kind}`, {
        id: input.highStakesOutcome.playerId,
        name: input.highStakesOutcome.name,
        gender: input.highStakesOutcome.gender,
      });
    }

    if (input.correctCount === 0) {
      this.questionsSinceGenericSpeak = 0;
      return this.pickCue('reveal.zero_correct', null);
    }

    if (input.correctCount > 0 && input.isNewLeader && input.newLeaderId && input.newLeaderName) {
      this.questionsSinceGenericSpeak = 0;
      return this.pickCue('reveal.new_leader', {
        id: input.newLeaderId,
        name: input.newLeaderName,
        gender: input.newLeaderGender,
      });
    }

    if (input.brokenStreakPlayer && input.brokenStreakPlayer.previousStreak >= 3) {
      this.questionsSinceGenericSpeak = 0;
      return this.pickCue('reveal.streak_broken', {
        id: input.brokenStreakPlayer.playerId,
        name: input.brokenStreakPlayer.name,
        gender: input.brokenStreakPlayer.gender,
      });
    }

    if (input.hotStreakPlayer && input.hotStreakPlayer.streak >= 3) {
      this.questionsSinceGenericSpeak = 0;
      return this.pickCue('reveal.streak_hot', {
        id: input.hotStreakPlayer.playerId,
        name: input.hotStreakPlayer.name,
        gender: input.hotStreakPlayer.gender,
      });
    }

    const wrongRatio =
      input.totalPlayers > 0 ? (input.totalPlayers - input.correctCount) / input.totalPlayers : 0;
    if (input.totalPlayers >= 2 && wrongRatio >= 0.6) {
      this.questionsSinceGenericSpeak = 0;
      return this.pickCue('reveal.heavy_fail', null);
    }

    if (input.totalPlayers >= 2 && input.correctCount === input.totalPlayers) {
      this.questionsSinceGenericSpeak = 0;
      return this.pickCue('reveal.all_correct', null);
    }

    if (input.fastestCorrectPlayer && input.fastestCorrectPlayer.responseTimeMs <= 2500) {
      this.questionsSinceGenericSpeak = 0;
      return this.pickCue('reveal.speed_king', {
        id: input.fastestCorrectPlayer.playerId,
        name: input.fastestCorrectPlayer.name,
        gender: input.fastestCorrectPlayer.gender,
      });
    }

    // Budget de parole : sur une question ordinaire, Rick commente ~1 fois sur 2
    this.questionsSinceGenericSpeak += 1;
    if (this.questionsSinceGenericSpeak < 2) {
      return null;
    }
    this.questionsSinceGenericSpeak = 0;

    const useTease = Math.abs(input.seed) % 2 === 1;
    if (useTease) {
      return this.pickCue('reveal.default_tease', null);
    }
    return this.pickCue(
      'reveal.default_praise',
      input.fastestCorrectPlayer
        ? {
            id: input.fastestCorrectPlayer.playerId,
            name: input.fastestCorrectPlayer.name,
            gender: input.fastestCorrectPlayer.gender,
          }
        : null,
    );
  }

  buildScoreboardCue(players: readonly PlayerInGame[]): HostAudioCue | null {
    if (players.length === 0) {
      return this.pickCue('scoreboard.next_round', null);
    }

    const sorted = [...players].sort((a, b) => a.rank - b.rank || b.score - a.score);
    const leader = sorted[0];
    const second = sorted[1];
    const last = sorted[sorted.length - 1];

    // Remontada : un joueur a gagné >= 2 places
    const biggestClimber = sorted.find((p) => p.previousRank - p.rank >= 2);
    if (biggestClimber) {
      return this.pickCue('scoreboard.comeback', {
        id: biggestClimber.playerId,
        name: biggestClimber.name,
        gender: getCharacterGender(biggestClimber.avatarId),
      });
    }

    if (leader && second) {
      const gap = leader.score - second.score;
      if (gap >= 500) {
        return this.pickCue('scoreboard.dominant_leader', {
          id: leader.playerId,
          name: leader.name,
          gender: getCharacterGender(leader.avatarId),
        });
      }
      if (gap <= 150 && leader.score > 0) {
        return this.pickCue('scoreboard.close_race', null);
      }
    }

    if (last && leader && last.playerId !== leader.playerId && last.score < leader.score) {
      if (Math.random() < 0.45) {
        return this.pickCue('scoreboard.last_place', {
          id: last.playerId,
          name: last.name,
          gender: getCharacterGender(last.avatarId),
        });
      }
    }

    return this.pickCue('scoreboard.next_round', null);
  }

  buildPodiumWinnerCue(winner: TargetPlayerRef | null): HostAudioCue | null {
    return this.pickCue('podium.winner', winner);
  }

  buildPodiumLastPlaceCue(lastPlayer: TargetPlayerRef | null): HostAudioCue | null {
    return this.pickCue('podium.last_place_roast', lastPlayer);
  }
}
