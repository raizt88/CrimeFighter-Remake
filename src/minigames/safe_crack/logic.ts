import type { MinigameContext, MinigameResult } from '../../contracts/minigame.ts';
import { createRng } from '../../engine/rng.ts';

export const SAFE_DURATION_SEC = 8.0;
export const MAX_ALARM_STRIKES = 3;
export const MISS_TIME_PENALTY_SEC = 0.85;
export const MAX_SAFE_DT_SEC = 0.05;

const TWO_PI = Math.PI * 2;

export type SafeCrackStatus =
  | 'playing'
  | 'success'
  | 'partial'
  | 'busted'
  | 'escaped';

export interface SafeCrackState {
  readonly status: SafeCrackStatus;
  readonly seed: number;
  readonly rngState: number;
  readonly difficulty: number;
  readonly heat: number;
  readonly totalPins: number;
  readonly pinsCracked: number;
  readonly strikes: number;
  readonly maxStrikes: number;
  readonly timeRemainingSec: number;
  readonly durationSec: number;
  readonly needleAngle: number;
  readonly needleSpeedRadPerSec: number;
  readonly direction: 1 | -1;
  readonly sweetSpotAngle: number;
  readonly sweetSpotHalfWidth: number;
  readonly lastFeedback: 'none' | 'hit' | 'miss';
  readonly feedbackTimerSec: number;
}

export function normalizeAngle(angle: number): number {
  const mod = angle % TWO_PI;
  return mod < 0 ? mod + TWO_PI : mod;
}

export function angularDistance(a: number, b: number): number {
  const diff = Math.abs(normalizeAngle(a) - normalizeAngle(b));
  return Math.min(diff, TWO_PI - diff);
}

function getBestIntelligence(context: MinigameContext): number {
  let best = 0;
  for (const memberId of context.memberIds) {
    const stats = context.stats[memberId];
    if (stats !== undefined && stats.intelligence > best) {
      best = stats.intelligence;
    }
  }
  return best > 0 ? best : 5;
}

function computeSweetSpotHalfWidth(difficulty: number, intelligence: number): number {
  const base = difficulty <= 1 ? 0.36 : difficulty === 2 ? 0.29 : 0.24;
  const intelBonus = Math.min(0.14, Math.max(0, (intelligence - 4) * 0.025));
  return Math.min(0.48, Math.max(0.18, base + intelBonus));
}

function computeNeedleSpeed(
  difficulty: number,
  heat: number,
  pinsCracked: number,
): number {
  const diffScale = 1 + Math.max(0, difficulty - 1) * 0.28;
  const heatScale = 1 + Math.min(100, Math.max(0, heat)) * 0.004;
  const pinScale = 1 + pinsCracked * 0.16;
  return 2.45 * diffScale * heatScale * pinScale;
}

function pickNextSweetSpot(
  rng: ReturnType<typeof createRng>,
  currentNeedle: number,
): number {
  // Mindestens ~75° Abstand zur Nadel, damit nie sofort unfair oder doppelt geklickt wird.
  const minOffset = 1.3;
  const maxOffset = TWO_PI - 1.3;
  const offset = minOffset + rng.next() * (maxOffset - minOffset);
  return normalizeAngle(currentNeedle + offset);
}

export function createSafeCrackState(context: MinigameContext): SafeCrackState {
  const rng = createRng(context.seed);
  const difficulty = Math.max(1, Math.min(3, Math.round(context.difficulty ?? 1)));
  const totalPins = difficulty <= 1 ? 3 : difficulty === 2 ? 4 : 5;
  const intelligence = getBestIntelligence(context);
  const sweetSpotHalfWidth = computeSweetSpotHalfWidth(difficulty, intelligence);
  const needleAngle = normalizeAngle(rng.next() * TWO_PI);
  const sweetSpotAngle = pickNextSweetSpot(rng, needleAngle);

  return {
    status: 'playing',
    seed: context.seed,
    rngState: rng.getState(),
    difficulty,
    heat: Math.min(100, Math.max(0, context.heat)),
    totalPins,
    pinsCracked: 0,
    strikes: 0,
    maxStrikes: MAX_ALARM_STRIKES,
    timeRemainingSec: SAFE_DURATION_SEC,
    durationSec: SAFE_DURATION_SEC,
    needleAngle,
    needleSpeedRadPerSec: computeNeedleSpeed(difficulty, context.heat, 0),
    direction: 1,
    sweetSpotAngle,
    sweetSpotHalfWidth,
    lastFeedback: 'none',
    feedbackTimerSec: 0,
  };
}

export function stepSafeCrack(
  state: SafeCrackState,
  rawDtSec: number,
): SafeCrackState {
  const dtSec = Number.isFinite(rawDtSec)
    ? Math.min(Math.max(0, rawDtSec), MAX_SAFE_DT_SEC)
    : 0;

  if (state.status !== 'playing') {
    return {
      ...state,
      feedbackTimerSec: Math.max(0, state.feedbackTimerSec - dtSec),
    };
  }

  const nextTime = Math.max(0, state.timeRemainingSec - dtSec);
  const nextAngle = normalizeAngle(
    state.needleAngle + state.direction * state.needleSpeedRadPerSec * dtSec,
  );
  const nextFeedbackTimer = Math.max(0, state.feedbackTimerSec - dtSec);

  if (nextTime <= 0) {
    return {
      ...state,
      status: state.pinsCracked >= 1 ? 'partial' : 'busted',
      timeRemainingSec: 0,
      needleAngle: nextAngle,
      feedbackTimerSec: nextFeedbackTimer,
    };
  }

  return {
    ...state,
    timeRemainingSec: nextTime,
    needleAngle: nextAngle,
    feedbackTimerSec: nextFeedbackTimer,
    lastFeedback: nextFeedbackTimer <= 0 ? 'none' : state.lastFeedback,
  };
}

export function isNeedleInSweetSpot(state: SafeCrackState): boolean {
  return (
    angularDistance(state.needleAngle, state.sweetSpotAngle) <=
    state.sweetSpotHalfWidth
  );
}

export function attemptSafeLock(state: SafeCrackState): SafeCrackState {
  if (state.status !== 'playing') return state;

  if (isNeedleInSweetSpot(state)) {
    const nextPins = state.pinsCracked + 1;
    if (nextPins >= state.totalPins) {
      return {
        ...state,
        status: 'success',
        pinsCracked: nextPins,
        lastFeedback: 'hit',
        feedbackTimerSec: 0.4,
      };
    }

    const rng = createRng(state.rngState);
    const nextDirection: 1 | -1 = state.direction === 1 ? -1 : 1;
    const nextSweetSpot = pickNextSweetSpot(rng, state.needleAngle);

    return {
      ...state,
      rngState: rng.getState(),
      pinsCracked: nextPins,
      direction: nextDirection,
      needleSpeedRadPerSec: computeNeedleSpeed(
        state.difficulty,
        state.heat,
        nextPins,
      ),
      sweetSpotAngle: nextSweetSpot,
      lastFeedback: 'hit',
      feedbackTimerSec: 0.25,
    };
  }

  const nextStrikes = state.strikes + 1;
  const nextTime = Math.max(0, state.timeRemainingSec - MISS_TIME_PENALTY_SEC);
  if (nextStrikes >= state.maxStrikes) {
    return {
      ...state,
      status: 'busted',
      strikes: nextStrikes,
      timeRemainingSec: nextTime,
      lastFeedback: 'miss',
      feedbackTimerSec: 0.45,
    };
  }

  if (nextTime <= 0) {
    return {
      ...state,
      status: state.pinsCracked >= 1 ? 'partial' : 'busted',
      strikes: nextStrikes,
      timeRemainingSec: 0,
      lastFeedback: 'miss',
      feedbackTimerSec: 0.45,
    };
  }

  return {
    ...state,
    strikes: nextStrikes,
    timeRemainingSec: nextTime,
    lastFeedback: 'miss',
    feedbackTimerSec: 0.3,
  };
}

export function abortSafeCrack(state: SafeCrackState): SafeCrackState {
  if (state.status !== 'playing') return state;
  return {
    ...state,
    status: 'escaped',
    lastFeedback: 'none',
    feedbackTimerSec: 0,
  };
}

export function toSafeCrackResult(state: SafeCrackState): MinigameResult {
  if (state.status === 'playing') {
    throw new Error('Cannot build MinigameResult while safe_crack is still playing.');
  }

  if (state.status === 'escaped') {
    return {
      outcome: 'escaped',
      lootCash: 0,
      isMarkedCash: false,
      heatDelta: 2,
    };
  }

  if (state.status === 'busted') {
    return {
      outcome: 'busted',
      lootCash: 0,
      isMarkedCash: false,
      heatDelta: 12,
      triggeredFlags: state.strikes >= state.maxStrikes ? ['safe_alarm_tripped'] : [],
    };
  }

  // Standalone-Fallbackwerte; bei verknüpften Coups überschreibt opportunityManager Beute/Basis-Heat.
  const standaloneBase = state.difficulty === 1 ? 850 : state.difficulty === 2 ? 2600 : 4200;
  const isMarkedCash = state.difficulty >= 2;
  const strikeHeat = state.strikes * 3;

  if (state.status === 'success') {
    return {
      outcome: 'success',
      lootCash: standaloneBase,
      isMarkedCash,
      heatDelta: strikeHeat,
      statusDelta: 0,
      ...(strikeHeat > 0 ? { triggeredFlags: ['safe_clumsy_marks'] } : {}),
    };
  }

  return {
    outcome: 'partial',
    lootCash: Math.round(standaloneBase * 0.45),
    isMarkedCash,
    heatDelta: strikeHeat + 2,
    statusDelta: 0,
    ...(strikeHeat > 0 ? { triggeredFlags: ['safe_clumsy_marks'] } : {}),
  };
}
