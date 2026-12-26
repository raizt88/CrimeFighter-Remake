import { describe, expect, it } from 'vitest';
import type { MinigameContext } from '../src/contracts/minigame.ts';
import { minigameResultSchema } from '../src/data/opportunity.schema.ts';
import {
  abortSafeCrack,
  attemptSafeLock,
  createSafeCrackState,
  MAX_ALARM_STRIKES,
  SAFE_DURATION_SEC,
  stepSafeCrack,
  toSafeCrackResult,
} from '../src/minigames/safe_crack/logic.ts';

function makeContext(overrides?: Partial<MinigameContext>): MinigameContext {
  return {
    memberIds: ['boss'],
    stats: {
      boss: { strength: 5, intelligence: 6, brutality: 4 },
    },
    itemIds: [],
    perkIds: [],
    heat: 10,
    seed: 1993,
    difficulty: 1,
    ...overrides,
  };
}

describe('safe_crack headless arcade logic', () => {
  it('initializes deterministically and widens sweet spot with higher intelligence', () => {
    const a = createSafeCrackState(makeContext({ seed: 777 }));
    const b = createSafeCrackState(makeContext({ seed: 777 }));
    expect(a).toEqual(b);
    expect(a.totalPins).toBe(3);

    const highIntel = createSafeCrackState(
      makeContext({
        stats: { boss: { strength: 3, intelligence: 9, brutality: 2 } },
      }),
    );
    expect(highIntel.sweetSpotHalfWidth).toBeGreaterThan(a.sweetSpotHalfWidth);

    const tier2 = createSafeCrackState(makeContext({ difficulty: 2 }));
    expect(tier2.totalPins).toBe(4);
  });

  it('reaches success when hitting all pins inside the sweet spot and passes schema validation', () => {
    let state = createSafeCrackState(makeContext({ difficulty: 1 }));
    while (state.status === 'playing') {
      state = { ...state, needleAngle: state.sweetSpotAngle };
      state = attemptSafeLock(state);
    }

    expect(state.status).toBe('success');
    expect(state.pinsCracked).toBe(state.totalPins);

    const result = minigameResultSchema.parse(toSafeCrackResult(state));
    expect(result.outcome).toBe('success');
    expect(result.lootCash).toBeGreaterThan(0);
    expect(result.heatDelta).toBe(0);
  });

  it('triggers busted after 3 alarm misses with heat penalty', () => {
    let state = createSafeCrackState(makeContext());
    for (let i = 0; i < MAX_ALARM_STRIKES; i += 1) {
      // Gegenüberliegende Seite garantiert Miss
      state = { ...state, needleAngle: state.sweetSpotAngle + Math.PI };
      state = attemptSafeLock(state);
    }

    expect(state.status).toBe('busted');
    const result = minigameResultSchema.parse(toSafeCrackResult(state));
    expect(result.outcome).toBe('busted');
    expect(result.lootCash).toBe(0);
    expect(result.heatDelta).toBeGreaterThan(0);
    expect(result.triggeredFlags).toContain('safe_alarm_tripped');
  });

  it('clamps dt spikes and returns partial on timeout with >= 1 cracked pin', () => {
    let state = createSafeCrackState(makeContext());
    // Ein riesiger dt-Sprung darf maximal 0.05s abziehen
    state = stepSafeCrack(state, 5.0);
    expect(state.timeRemainingSec).toBeCloseTo(SAFE_DURATION_SEC - 0.05, 5);

    // 1 Riegel treffen, dann Zeit ablaufen lassen -> partial
    state = { ...state, needleAngle: state.sweetSpotAngle };
    state = attemptSafeLock(state);
    expect(state.pinsCracked).toBe(1);

    for (let i = 0; i < 200 && state.status === 'playing'; i += 1) {
      state = stepSafeCrack(state, 0.05);
    }
    expect(state.status).toBe('partial');

    const result = minigameResultSchema.parse(toSafeCrackResult(state));
    expect(result.outcome).toBe('partial');
    expect(result.lootCash).toBeGreaterThan(0);
  });

  it('returns escaped with 0 loot on abort', () => {
    const aborted = abortSafeCrack(createSafeCrackState(makeContext()));
    expect(aborted.status).toBe('escaped');
    const result = minigameResultSchema.parse(toSafeCrackResult(aborted));
    expect(result.outcome).toBe('escaped');
    expect(result.lootCash).toBe(0);
  });

  it('guards against NaN dt after finish and throws if result requested while playing', () => {
    const playing = createSafeCrackState(makeContext());
    expect(() => toSafeCrackResult(playing)).toThrow();

    const finished = abortSafeCrack(playing);
    const stepped = stepSafeCrack({ ...finished, feedbackTimerSec: 0.3 }, Number.NaN);
    expect(Number.isFinite(stepped.feedbackTimerSec)).toBe(true);
    expect(stepped.feedbackTimerSec).toBe(0.3);
  });
});
