import type { MinigameContext, MinigameResult } from '../../contracts/minigame.ts';
import { createRng } from '../../engine/rng.ts';

export const PARK_COLS = 25;
export const PARK_ROWS = 13;
export const PARK_DURATION_SEC = 42;
export const PARK_PLAYER_SPEED = 4.6;
export const PARK_GUARD_SPEED = 2.05;
export const PARK_GUARD_VISION_RANGE = 3;
export const TREAT_LIFETIME_SEC = 6.0;
export const TREAT_SNIFF_SEC = 2.2;
export const TREAT_LURE_DIST = 6;
export const BASE_TREATS = 3;
export const POUCH_BONUS_TREATS = 2;

export type ParkMoveDir = 'up' | 'down' | 'left' | 'right' | 'none';
export type ParkCardinalDir = Exclude<ParkMoveDir, 'none'>;

export interface ParkPoint {
  readonly x: number;
  readonly y: number;
}

export interface ParkTile {
  readonly x: number;
  readonly y: number;
}

export interface ParkGuardState {
  readonly id: string;
  readonly pos: ParkPoint;
  readonly dir: ParkCardinalDir;
  readonly targetTile: ParkTile;
  readonly patrolPoints: readonly ParkTile[];
  readonly patrolIndex: number;
  readonly sniffTimerSec: number;
  readonly alertedByTreat: boolean;
}

export interface DroppedTreat {
  readonly pos: ParkTile;
  readonly remainingSec: number;
}

export interface DogParkState {
  readonly seed: number;
  readonly cols: number;
  readonly rows: number;
  readonly hedges: readonly (readonly boolean[])[];
  readonly exitTile: ParkTile;
  readonly playerPos: ParkPoint;
  readonly poodlePos: ParkPoint;
  readonly hasPoodle: boolean;
  readonly guards: readonly ParkGuardState[];
  readonly treatsLeft: number;
  readonly droppedTreat: DroppedTreat | null;
  readonly durationSec: number;
  readonly timeRemainingSec: number;
  readonly elapsedSec: number;
  readonly status: 'playing' | 'success' | 'escaped' | 'busted';
}

const PARK_ASCII: readonly string[] = [
  '#########################',
  '#.......................#',
  '#.##.###.#.#.###.###.##.#',
  '#....#...#.#...#...#....#',
  '####.#.#.###.#.#.#.####.#',
  '#......#.....#...#......#',
  '#.####.###.#.###.####.###',
  '#...#....#.#.#....#.....#',
  '#.#.#.##.#.#.#.##.#.###.#',
  '#.#...#..#...#..#...#...#',
  '#.##.##.#######.##.##.#.#',
  '#.......................#',
  '#########################',
];

export const PARK_HEDGES: readonly (readonly boolean[])[] = PARK_ASCII.map((row) =>
  [...row].map((ch) => ch === '#'),
);

const DIR_DELTAS: Readonly<Record<ParkCardinalDir, ParkTile>> = {
  up: { x: 0, y: -1 },
  down: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
};

const CARDINALS: readonly ParkCardinalDir[] = ['up', 'down', 'left', 'right'];

function clampFinite(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, value));
}

export function isWalkableParkTile(
  hedges: readonly (readonly boolean[])[],
  x: number,
  y: number,
): boolean {
  if (!Number.isInteger(x) || !Number.isInteger(y)) return false;
  if (y < 0 || y >= hedges.length) return false;
  const row = hedges[y];
  if (row === undefined || x < 0 || x >= row.length) return false;
  return row[x] === false;
}

function manhattan(a: ParkPoint, b: ParkPoint): number {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
}

function findNextStepTowards(
  hedges: readonly (readonly boolean[])[],
  start: ParkTile,
  goal: ParkTile,
): ParkTile {
  if (start.x === goal.x && start.y === goal.y) return start;
  const startKey = `${start.x},${start.y}`;
  const goalKey = `${goal.x},${goal.y}`;
  const visited = new Set<string>([startKey]);
  const parent = new Map<string, ParkTile>();
  const queue: ParkTile[] = [start];

  while (queue.length > 0) {
    const cur = queue.shift();
    if (cur === undefined) break;
    const curKey = `${cur.x},${cur.y}`;
    if (curKey === goalKey) break;

    for (const dir of CARDINALS) {
      const d = DIR_DELTAS[dir];
      const next: ParkTile = { x: cur.x + d.x, y: cur.y + d.y };
      const key = `${next.x},${next.y}`;
      if (!isWalkableParkTile(hedges, next.x, next.y) || visited.has(key)) continue;
      visited.add(key);
      parent.set(key, cur);
      queue.push(next);
    }
  }

  if (!visited.has(goalKey)) return start;
  let trace: ParkTile = goal;
  while (true) {
    const prev = parent.get(`${trace.x},${trace.y}`);
    if (prev === undefined) return start;
    if (prev.x === start.x && prev.y === start.y) return trace;
    trace = prev;
  }
}

function dirFromDelta(dx: number, dy: number, fallback: ParkCardinalDir): ParkCardinalDir {
  if (Math.abs(dx) >= Math.abs(dy)) {
    if (dx > 0.01) return 'right';
    if (dx < -0.01) return 'left';
  }
  if (dy > 0.01) return 'down';
  if (dy < -0.01) return 'up';
  return fallback;
}

export function getGuardVisionTiles(
  hedges: readonly (readonly boolean[])[],
  guard: Pick<ParkGuardState, 'pos' | 'dir' | 'sniffTimerSec'>,
): ParkTile[] {
  if (guard.sniffTimerSec > 0) return [];
  const d = DIR_DELTAS[guard.dir];
  const baseX = Math.round(guard.pos.x);
  const baseY = Math.round(guard.pos.y);
  const tiles: ParkTile[] = [];

  for (let dist = 1; dist <= PARK_GUARD_VISION_RANGE; dist += 1) {
    const tx = baseX + d.x * dist;
    const ty = baseY + d.y * dist;
    if (!isWalkableParkTile(hedges, tx, ty)) break;
    tiles.push({ x: tx, y: ty });
  }
  return tiles;
}

export function createDogParkState(context: MinigameContext): DogParkState {
  const rng = createRng(Number.isFinite(context.seed) ? context.seed : 1993);
  const hasPouch = context.itemIds.includes('treat_pouch');
  const difficulty = clampFinite(context.difficulty ?? 2, 1, 3, 2);

  const routes: readonly (readonly ParkTile[])[] = [
    [
      { x: 10, y: 1 },
      { x: 16, y: 1 },
      { x: 16, y: 5 },
      { x: 10, y: 5 },
    ],
    [
      { x: 4, y: 11 },
      { x: 15, y: 11 },
      { x: 15, y: 9 },
      { x: 4, y: 9 },
    ],
    [
      { x: 23, y: 11 },
      { x: 23, y: 5 },
      { x: 19, y: 5 },
      { x: 19, y: 11 },
    ],
  ];

  const guardCount = difficulty >= 2 ? 3 : 2;
  const guards: ParkGuardState[] = [];
  for (let i = 0; i < guardCount; i += 1) {
    const patrolPoints = routes[i] ?? routes[0];
    if (patrolPoints === undefined) continue;
    const startIdx = rng.nextInt(0, patrolPoints.length - 1);
    const start = patrolPoints[startIdx] ?? { x: 11, y: 1 };
    const nextIdx = (startIdx + 1) % patrolPoints.length;
    const target = patrolPoints[nextIdx] ?? start;
    guards.push({
      id: `guard_${i + 1}`,
      pos: { x: start.x, y: start.y },
      dir: dirFromDelta(target.x - start.x, target.y - start.y, 'right'),
      targetTile: start,
      patrolPoints,
      patrolIndex: nextIdx,
      sniffTimerSec: 0,
      alertedByTreat: false,
    });
  }

  return {
    seed: Number.isFinite(context.seed) ? context.seed : 1993,
    cols: PARK_COLS,
    rows: PARK_ROWS,
    hedges: PARK_HEDGES,
    exitTile: { x: 1, y: 11 },
    playerPos: { x: 1, y: 11 },
    poodlePos: { x: 22, y: 1 },
    hasPoodle: false,
    guards,
    treatsLeft: BASE_TREATS + (hasPouch ? POUCH_BONUS_TREATS : 0),
    droppedTreat: null,
    durationSec: PARK_DURATION_SEC,
    timeRemainingSec: PARK_DURATION_SEC,
    elapsedSec: 0,
    status: 'playing',
  };
}

export function dropTreat(state: DogParkState): DogParkState {
  if (state.status !== 'playing') return state;
  if (state.treatsLeft <= 0 || state.droppedTreat !== null) return state;

  const tile: ParkTile = {
    x: Math.max(0, Math.min(state.cols - 1, Math.round(state.playerPos.x))),
    y: Math.max(0, Math.min(state.rows - 1, Math.round(state.playerPos.y))),
  };
  if (!isWalkableParkTile(state.hedges, tile.x, tile.y)) return state;

  return {
    ...state,
    treatsLeft: state.treatsLeft - 1,
    droppedTreat: {
      pos: tile,
      remainingSec: TREAT_LIFETIME_SEC,
    },
  };
}

function moveWithSliding(
  hedges: readonly (readonly boolean[])[],
  pos: ParkPoint,
  dir: ParkMoveDir,
  stepDist: number,
): ParkPoint {
  if (dir === 'none' || stepDist <= 0) return pos;
  const d = DIR_DELTAS[dir];
  const candX = pos.x + d.x * stepDist;
  const candY = pos.y + d.y * stepDist;
  const tileX = Math.round(candX);
  const tileY = Math.round(candY);

  if (isWalkableParkTile(hedges, tileX, tileY)) {
    // Sanfte Korridor-Zentrierung gegen Hängenbleiben an Hecken-Ecken
    const snapX = d.x === 0 ? pos.x + (Math.round(pos.x) - pos.x) * Math.min(1, stepDist * 6) : candX;
    const snapY = d.y === 0 ? pos.y + (Math.round(pos.y) - pos.y) * Math.min(1, stepDist * 6) : candY;
    return { x: snapX, y: snapY };
  }

  return pos;
}

export function stepDogPark(
  state: DogParkState,
  inputDir: ParkMoveDir,
  rawDtSec: number,
): DogParkState {
  if (state.status !== 'playing') return state;
  const dt = Number.isFinite(rawDtSec) ? Math.max(0, Math.min(rawDtSec, 0.05)) : 0;

  const nextTime = Math.max(0, state.timeRemainingSec - dt);
  if (nextTime <= 0) {
    return { ...state, timeRemainingSec: 0, elapsedSec: state.elapsedSec + dt, status: 'busted' };
  }

  const nextPlayer = moveWithSliding(
    state.hedges,
    state.playerPos,
    inputDir,
    PARK_PLAYER_SPEED * dt,
  );

  // Leckerli-Lebensdauer
  const nextTreat: DroppedTreat | null =
    state.droppedTreat !== null && state.droppedTreat.remainingSec > dt
      ? {
          pos: state.droppedTreat.pos,
          remainingSec: state.droppedTreat.remainingSec - dt,
        }
      : null;

  // Pudel-Bewegung (läuft zu Leckerli oder folgt dem Spieler)
  let nextPoodle = state.poodlePos;
  let hasPoodle = state.hasPoodle;
  if (!hasPoodle) {
    if (manhattan(nextPlayer, nextPoodle) < 0.72) {
      hasPoodle = true;
    } else if (
      nextTreat !== null &&
      manhattan(nextPoodle, nextTreat.pos) <= TREAT_LURE_DIST
    ) {
      const startTile = { x: Math.round(nextPoodle.x), y: Math.round(nextPoodle.y) };
      const stepTile = findNextStepTowards(state.hedges, startTile, nextTreat.pos);
      const dx = stepTile.x - nextPoodle.x;
      const dy = stepTile.y - nextPoodle.y;
      const len = Math.hypot(dx, dy);
      if (len > 0.02) {
        const move = Math.min(len, 1.8 * dt);
        nextPoodle = {
          x: nextPoodle.x + (dx / len) * move,
          y: nextPoodle.y + (dy / len) * move,
        };
      }
    }
  } else {
    const dist = Math.hypot(nextPlayer.x - nextPoodle.x, nextPlayer.y - nextPoodle.y);
    if (dist > 0.75) {
      const startTile = { x: Math.round(nextPoodle.x), y: Math.round(nextPoodle.y) };
      const playerTile = { x: Math.round(nextPlayer.x), y: Math.round(nextPlayer.y) };
      const stepTile = findNextStepTowards(state.hedges, startTile, playerTile);
      const dx = stepTile.x - nextPoodle.x;
      const dy = stepTile.y - nextPoodle.y;
      const len = Math.hypot(dx, dy);
      if (len > 0.02) {
        const followMove = Math.min(len, PARK_PLAYER_SPEED * dt);
        nextPoodle = {
          x: nextPoodle.x + (dx / len) * followMove,
          y: nextPoodle.y + (dy / len) * followMove,
        };
      }
    }
  }

  // Park-Wachen + Leckerli-Ablenkung + Sichtkegel-Erkennung
  let caught = false;
  const nextGuards = state.guards.map((guard): ParkGuardState => {
    if (guard.sniffTimerSec > 0) {
      return { ...guard, sniffTimerSec: Math.max(0, guard.sniffTimerSec - dt) };
    }

    const lured =
      nextTreat !== null && manhattan(guard.pos, nextTreat.pos) <= TREAT_LURE_DIST;
    const curTile = { x: Math.round(guard.pos.x), y: Math.round(guard.pos.y) };
    let goalTile = guard.patrolPoints[guard.patrolIndex] ?? curTile;
    let nextPatrolIndex = guard.patrolIndex;

    if (lured && nextTreat !== null) {
      goalTile = nextTreat.pos;
    } else if (curTile.x === goalTile.x && curTile.y === goalTile.y) {
      nextPatrolIndex = (guard.patrolIndex + 1) % guard.patrolPoints.length;
      goalTile = guard.patrolPoints[nextPatrolIndex] ?? curTile;
    }

    let nextTarget = guard.targetTile;
    if (
      Math.hypot(guard.targetTile.x - guard.pos.x, guard.targetTile.y - guard.pos.y) <
      0.08
    ) {
      nextTarget = findNextStepTowards(state.hedges, curTile, goalTile);
    }

    const dx = nextTarget.x - guard.pos.x;
    const dy = nextTarget.y - guard.pos.y;
    const dist = Math.hypot(dx, dy);
    const speed = lured ? PARK_GUARD_SPEED * 1.15 : PARK_GUARD_SPEED;
    let nextPos = guard.pos;
    let nextDir = guard.dir;
    if (dist > 0.01) {
      const move = Math.min(dist, speed * dt);
      nextPos = { x: guard.pos.x + (dx / dist) * move, y: guard.pos.y + (dy / dist) * move };
      nextDir = dirFromDelta(dx, dy, guard.dir);
    }

    let sniffTimerSec = 0;
    if (lured && nextTreat !== null && manhattan(nextPos, nextTreat.pos) < 0.45) {
      sniffTimerSec = TREAT_SNIFF_SEC;
    }

    const updatedGuard: ParkGuardState = {
      ...guard,
      pos: nextPos,
      dir: nextDir,
      targetTile: nextTarget,
      patrolIndex: nextPatrolIndex,
      sniffTimerSec,
      alertedByTreat: lured,
    };

    if (sniffTimerSec <= 0) {
      if (manhattan(nextPos, nextPlayer) < 0.62) {
        caught = true;
      } else {
        const cone = getGuardVisionTiles(state.hedges, updatedGuard);
        const pTileX = Math.round(nextPlayer.x);
        const pTileY = Math.round(nextPlayer.y);
        if (cone.some((tile) => tile.x === pTileX && tile.y === pTileY)) {
          caught = true;
        }
      }
    }

    return updatedGuard;
  });

  if (caught) {
    return {
      ...state,
      playerPos: nextPlayer,
      poodlePos: nextPoodle,
      hasPoodle,
      guards: nextGuards,
      droppedTreat: nextTreat,
      timeRemainingSec: nextTime,
      elapsedSec: state.elapsedSec + dt,
      status: 'busted',
    };
  }

  const atExit = manhattan(nextPlayer, state.exitTile) < 0.55;
  const nextStatus: DogParkState['status'] =
    hasPoodle && atExit ? 'success' : 'playing';

  return {
    ...state,
    playerPos: nextPlayer,
    poodlePos: nextPoodle,
    hasPoodle,
    guards: nextGuards,
    droppedTreat: nextTreat,
    timeRemainingSec: nextTime,
    elapsedSec: state.elapsedSec + dt,
    status: nextStatus,
  };
}

export function abortDogPark(state: DogParkState): DogParkState {
  if (state.status !== 'playing') return state;
  return { ...state, status: 'escaped' };
}

export function toDogParkResult(state: DogParkState): MinigameResult {
  if (state.status === 'playing') {
    throw new Error('Cannot convert active dog_park_labyrinth session to MinigameResult.');
  }
  if (state.status === 'success') {
    return {
      outcome: 'success',
      lootCash: 0,
      isMarkedCash: true,
      heatDelta: 0,
    };
  }
  if (state.status === 'escaped') {
    return {
      outcome: 'escaped',
      lootCash: 0,
      isMarkedCash: false,
      heatDelta: 0,
    };
  }
  return {
    outcome: 'busted',
    lootCash: 0,
    isMarkedCash: false,
    heatDelta: 12,
  };
}
