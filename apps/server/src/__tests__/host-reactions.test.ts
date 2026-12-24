import { describe, expect, it } from 'vitest';
import { buildHostReaction } from '../engine/host-reactions.js';

const FORBIDDEN_LORE_REGEX = /C-137|Jerry|Wubba|portail|multivers|timeline|galaxie|dimension/i;

describe('buildHostReaction (commentaires universels & fahh rare)', () => {
  it('triggers clash on zero correct answers and throttles fahh with a 5-question cooldown', () => {
    const onCooldown = buildHostReaction({
      totalPlayers: 4,
      correctCount: 0,
      isNewLeader: false,
      newLeaderId: null,
      newLeaderName: null,
      fastestCorrectPlayer: null,
      brokenStreakPlayer: null,
      questionsSinceLastFahh: 2,
      seed: 0,
    });
    expect(onCooldown.mood).toBe('clash');
    expect(onCooldown.stinger).toBe('none');
    expect(onCooldown.line).not.toMatch(/FAAAAHHHHH/);

    const allowed = buildHostReaction({
      totalPlayers: 4,
      correctCount: 0,
      isNewLeader: false,
      newLeaderId: null,
      newLeaderName: null,
      fastestCorrectPlayer: null,
      brokenStreakPlayer: null,
      questionsSinceLastFahh: 5,
      seed: 0,
    });
    expect(allowed.mood).toBe('clash');
    expect(allowed.stinger).toBe('fahh');
    expect(allowed.line).toMatch(/FAAAAHHHHH/);
  });

  it('celebrates a new leader takeover', () => {
    const reaction = buildHostReaction({
      totalPlayers: 3,
      correctCount: 2,
      isNewLeader: true,
      newLeaderId: 'p-2',
      newLeaderName: 'Lucas',
      fastestCorrectPlayer: { playerId: 'p-2', name: 'Lucas', responseTimeMs: 1200 },
      brokenStreakPlayer: null,
      questionsSinceLastFahh: 6,
      seed: 1,
    });

    expect(reaction.mood).toBe('celebrate');
    expect(reaction.stinger).toBe('new_leader');
    expect(reaction.targetPlayerId).toBe('p-2');
    expect(reaction.line).toContain('Lucas');
  });

  it('respects cooldown for fahh on broken streak and triggers rarely once ready', () => {
    const onCooldown = buildHostReaction({
      totalPlayers: 4,
      correctCount: 1,
      isNewLeader: false,
      newLeaderId: 'p-1',
      newLeaderName: 'Alice',
      fastestCorrectPlayer: { playerId: 'p-1', name: 'Alice', responseTimeMs: 3500 },
      brokenStreakPlayer: { playerId: 'p-2', name: 'Bob', previousStreak: 4 },
      questionsSinceLastFahh: 4,
      seed: 0,
    });
    expect(onCooldown.mood).toBe('clash');
    expect(onCooldown.stinger).toBe('none');
    expect(onCooldown.line).toContain('Bob');

    const ready = buildHostReaction({
      totalPlayers: 4,
      correctCount: 1,
      isNewLeader: false,
      newLeaderId: 'p-1',
      newLeaderName: 'Alice',
      fastestCorrectPlayer: { playerId: 'p-1', name: 'Alice', responseTimeMs: 3500 },
      brokenStreakPlayer: { playerId: 'p-2', name: 'Bob', previousStreak: 4 },
      questionsSinceLastFahh: 6,
      seed: 0,
    });
    expect(ready.mood).toBe('clash');
    expect(ready.stinger).toBe('fahh');
    expect(ready.targetPlayerId).toBe('p-2');
    expect(ready.line).toContain('Bob');

    const skippedByRarity = buildHostReaction({
      totalPlayers: 4,
      correctCount: 1,
      isNewLeader: false,
      newLeaderId: 'p-1',
      newLeaderName: 'Alice',
      fastestCorrectPlayer: { playerId: 'p-1', name: 'Alice', responseTimeMs: 3500 },
      brokenStreakPlayer: { playerId: 'p-2', name: 'Bob', previousStreak: 4 },
      questionsSinceLastFahh: 6,
      seed: 1,
    });
    expect(skippedByRarity.stinger).toBe('none');
  });

  it('triggers sweep on unanimous correct answers and speed_king on fast buzz', () => {
    const sweep = buildHostReaction({
      totalPlayers: 3,
      correctCount: 3,
      isNewLeader: false,
      newLeaderId: 'p-1',
      newLeaderName: 'Alice',
      fastestCorrectPlayer: { playerId: 'p-1', name: 'Alice', responseTimeMs: 1100 },
      brokenStreakPlayer: null,
      questionsSinceLastFahh: 4,
      seed: 2,
    });
    expect(sweep.mood).toBe('impressed');
    expect(sweep.stinger).toBe('sweep');

    const fast = buildHostReaction({
      totalPlayers: 3,
      correctCount: 2,
      isNewLeader: false,
      newLeaderId: 'p-1',
      newLeaderName: 'Alice',
      fastestCorrectPlayer: { playerId: 'p-1', name: 'Alice', responseTimeMs: 1450 },
      brokenStreakPlayer: null,
      questionsSinceLastFahh: 4,
      seed: 2,
    });
    expect(fast.mood).toBe('impressed');
    expect(fast.stinger).toBe('speed_king');
    expect(fast.targetPlayerId).toBe('p-1');
  });

  it('throttles fahh on eliminations and celebrates the survivor winner', () => {
    const elimCooldown = buildHostReaction({
      totalPlayers: 3,
      correctCount: 2,
      isNewLeader: false,
      newLeaderId: 'p-1',
      newLeaderName: 'Alice',
      fastestCorrectPlayer: { playerId: 'p-1', name: 'Alice', responseTimeMs: 1200 },
      brokenStreakPlayer: null,
      questionsSinceLastFahh: 1,
      seed: 0,
      eliminatedNames: ['Bob'],
    });
    expect(elimCooldown.mood).toBe('clash');
    expect(elimCooldown.stinger).toBe('none');
    expect(elimCooldown.line).toContain('Bob');

    const elimFahh = buildHostReaction({
      totalPlayers: 3,
      correctCount: 2,
      isNewLeader: false,
      newLeaderId: 'p-1',
      newLeaderName: 'Alice',
      fastestCorrectPlayer: { playerId: 'p-1', name: 'Alice', responseTimeMs: 1200 },
      brokenStreakPlayer: null,
      questionsSinceLastFahh: 6,
      seed: 0,
      eliminatedNames: ['Bob'],
    });
    expect(elimFahh.stinger).toBe('fahh');
    expect(elimFahh.line).toMatch(/FAAAAHHHHH/);

    const winner = buildHostReaction({
      totalPlayers: 3,
      correctCount: 2,
      isNewLeader: false,
      newLeaderId: 'p-1',
      newLeaderName: 'Alice',
      fastestCorrectPlayer: { playerId: 'p-1', name: 'Alice', responseTimeMs: 1200 },
      brokenStreakPlayer: null,
      questionsSinceLastFahh: 0,
      seed: 2,
      sprintWinnerName: 'Alice',
    });
    expect(winner.mood).toBe('celebrate');
    expect(winner.line).toContain('Alice');
  });

  it('never uses Rick & Morty universe jargon in any reaction line across seeds', () => {
    for (let seed = 0; seed < 16; seed += 1) {
      const cases = [
        buildHostReaction({
          totalPlayers: 4,
          correctCount: 0,
          isNewLeader: false,
          newLeaderId: null,
          newLeaderName: null,
          fastestCorrectPlayer: null,
          brokenStreakPlayer: null,
          questionsSinceLastFahh: 6,
          seed,
        }),
        buildHostReaction({
          totalPlayers: 4,
          correctCount: 2,
          isNewLeader: true,
          newLeaderId: 'p-1',
          newLeaderName: 'Sam',
          fastestCorrectPlayer: { playerId: 'p-1', name: 'Sam', responseTimeMs: 1200 },
          brokenStreakPlayer: null,
          questionsSinceLastFahh: 6,
          seed,
        }),
        buildHostReaction({
          totalPlayers: 4,
          correctCount: 4,
          isNewLeader: false,
          newLeaderId: null,
          newLeaderName: null,
          fastestCorrectPlayer: { playerId: 'p-1', name: 'Sam', responseTimeMs: 3200 },
          brokenStreakPlayer: null,
          questionsSinceLastFahh: 6,
          seed,
        }),
        buildHostReaction({
          totalPlayers: 4,
          correctCount: 2,
          isNewLeader: false,
          newLeaderId: null,
          newLeaderName: null,
          fastestCorrectPlayer: { playerId: 'p-1', name: 'Sam', responseTimeMs: 3200 },
          brokenStreakPlayer: null,
          questionsSinceLastFahh: 6,
          seed,
        }),
        buildHostReaction({
          totalPlayers: 4,
          correctCount: 1,
          isNewLeader: false,
          newLeaderId: null,
          newLeaderName: null,
          fastestCorrectPlayer: { playerId: 'p-1', name: 'Sam', responseTimeMs: 1000 },
          brokenStreakPlayer: null,
          questionsSinceLastFahh: 6,
          seed,
          eliminatedNames: ['Alex'],
        }),
        buildHostReaction({
          totalPlayers: 4,
          correctCount: 1,
          isNewLeader: false,
          newLeaderId: 'p-1',
          newLeaderName: 'Sam',
          fastestCorrectPlayer: { playerId: 'p-1', name: 'Sam', responseTimeMs: 1000 },
          brokenStreakPlayer: null,
          questionsSinceLastFahh: 6,
          seed,
          sprintWinnerName: 'Sam',
        }),
      ];

      for (const reaction of cases) {
        expect(reaction.line).not.toMatch(FORBIDDEN_LORE_REGEX);
      }
    }
  });
});
