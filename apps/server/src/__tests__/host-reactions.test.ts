import { describe, expect, it } from 'vitest';
import { buildHostReaction } from '../engine/host-reactions.js';

describe('buildHostReaction (Rick animateur)', () => {
  it('triggers clash + fahh stinger when nobody gets the question right', () => {
    const reaction = buildHostReaction({
      totalPlayers: 4,
      correctCount: 0,
      isNewLeader: false,
      newLeaderId: null,
      newLeaderName: null,
      fastestCorrectPlayer: null,
      brokenStreakPlayer: null,
      questionsSinceLastFahh: 0,
      seed: 0,
    });

    expect(reaction.mood).toBe('clash');
    expect(reaction.stinger).toBe('fahh');
    expect(reaction.line).toMatch(/FAAAAHHHHH/);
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
      questionsSinceLastFahh: 5,
      seed: 1,
    });

    expect(reaction.mood).toBe('celebrate');
    expect(reaction.stinger).toBe('new_leader');
    expect(reaction.targetPlayerId).toBe('p-2');
    expect(reaction.line).toContain('Lucas');
  });

  it('respects anti-spam cooldown for fahh on broken streak / heavy fail', () => {
    const onCooldown = buildHostReaction({
      totalPlayers: 4,
      correctCount: 1,
      isNewLeader: false,
      newLeaderId: 'p-1',
      newLeaderName: 'Alice',
      fastestCorrectPlayer: { playerId: 'p-1', name: 'Alice', responseTimeMs: 3500 },
      brokenStreakPlayer: { playerId: 'p-2', name: 'Bob', previousStreak: 4 },
      questionsSinceLastFahh: 1,
      seed: 0,
    });
    expect(onCooldown.stinger).not.toBe('fahh');

    const ready = buildHostReaction({
      totalPlayers: 4,
      correctCount: 1,
      isNewLeader: false,
      newLeaderId: 'p-1',
      newLeaderName: 'Alice',
      fastestCorrectPlayer: { playerId: 'p-1', name: 'Alice', responseTimeMs: 3500 },
      brokenStreakPlayer: { playerId: 'p-2', name: 'Bob', previousStreak: 4 },
      questionsSinceLastFahh: 3,
      seed: 0,
    });
    expect(ready.mood).toBe('clash');
    expect(ready.stinger).toBe('fahh');
    expect(ready.targetPlayerId).toBe('p-2');
    expect(ready.line).toContain('Bob');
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

  it('triggers clash + fahh on Sprint Final elimination and celebrates the survivor winner', () => {
    const elim = buildHostReaction({
      totalPlayers: 3,
      correctCount: 2,
      isNewLeader: false,
      newLeaderId: 'p-1',
      newLeaderName: 'Alice',
      fastestCorrectPlayer: { playerId: 'p-1', name: 'Alice', responseTimeMs: 1200 },
      brokenStreakPlayer: null,
      questionsSinceLastFahh: 0,
      seed: 0,
      eliminatedNames: ['Bob'],
    });
    expect(elim.mood).toBe('clash');
    expect(elim.stinger).toBe('fahh');
    expect(elim.line).toContain('Bob');
    expect(elim.line).toMatch(/FAAAAHHHHH/);

    const winner = buildHostReaction({
      totalPlayers: 3,
      correctCount: 1,
      isNewLeader: true,
      newLeaderId: 'p-2',
      newLeaderName: 'Claire',
      fastestCorrectPlayer: { playerId: 'p-2', name: 'Claire', responseTimeMs: 900 },
      brokenStreakPlayer: null,
      questionsSinceLastFahh: 0,
      seed: 0,
      eliminatedNames: ['Bob'],
      sprintWinnerName: 'Claire',
    });
    expect(winner.mood).toBe('celebrate');
    expect(winner.stinger).toBe('new_leader');
    expect(winner.targetPlayerId).toBe('p-2');
    expect(winner.line).toContain('Claire');
  });
});
