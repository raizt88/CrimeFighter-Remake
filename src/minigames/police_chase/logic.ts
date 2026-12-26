import type { MinigameContext, MinigameResult } from '../../contracts/minigame.ts';
import { createRng } from '../../engine/rng.ts';

export const CHASE_COLS = 25;
export const CHASE_ROWS = 13;
export const CHASE_DURATION_SEC = 20.0;
export const MAX_CHASE_DT_SEC = 0.05;
export const CATCH_DISTANCE_TILES = 0.56;
export const EXIT_DISTANCE_TILES = 0.55;

export type MoveDir = 'none' | 'up' | 'down' | 'left' | 'right';
export type PoliceChaseStatus = 'playing' | 'escaped' | 'busted';

export interface FloatPos {
  readonly x: number;
  readonly y: number;
}

export interface GridPoint {
  readonly x: number;
  readonly y: number;
}

export interface ChaseCop {
  readonly id: string;
  readonly pos: FloatPos;
  readonly dir: MoveDir;
  readonly targetTile: GridPoint;
  readonly speedTilesPerSec: number;
  readonly phase: number;
}

export interface PoliceChaseState {
  readonly status: PoliceChaseStatus;
  readonly seed: number;
  readonly rngState: number;
  readonly difficulty: number;
  readonly heat: number;
  readonly cols: number;
  readonly rows: number;
  readonly walls: readonly (readonly boolean[])[];
  readonly playerPos: FloatPos;
  readonly playerSpeedTilesPerSec: number;
  readonly playerDir: MoveDir;
  readonly exitTile: GridPoint;
  readonly cops: readonly ChaseCop[];
  readonly timeRemainingSec: number;
  readonly durationSec: number;
  readonly elapsedSec: number;
  readonly lastStepFlashSec: number;
}

// 25×13 Hinterhof-Labyrinth mit mehreren Schleifen (keine unfairen Sackgassen vor dem Ausgang).
const MAZE_ROWS: readonly string[] = [
  '#########################',
  '#...........#...........#',
  '#.###.#####.#.#####.###.#',
  '#.#...#.....#.....#...#.#',
  '#.#.###.#.#####.#.###.#.#',
  '#.......#...#...#.......#',
  '###.###.###.#.###.###.###',
  '#.......#...#...#.......#',
  '#.#.###.#.#####.#.###.#.#',
  '#.#...#.....#.....#...#.#',
  '#.###.#####.#.#####.###.#',
  '#.......................#',
  '#########################',
];

const START_TILE: GridPoint = { x: 1, y: 11 };

const EXIT_CANDIDATES: readonly GridPoint[] = [
  { x: 23, y: 1 },
  { x: 1, y: 1 },
  { x: 23, y: 11 },
];

const DIR_VEC: Readonly<Record<MoveDir, GridPoint>> = {
  none: { x: 0, y: 0 },
  up: { x: 0, y: -1 },
  down: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
};

const CARDINAL_DIRS: readonly Exclude<MoveDir, 'none'>[] = [
  'up',
  'right',
  'down',
  'left',
];

function buildWalls(): readonly (readonly boolean[])[] {
  if (MAZE_ROWS.length !== CHASE_ROWS) {
    throw new Error(`Expected ${CHASE_ROWS} maze rows, got ${MAZE_ROWS.length}.`);
  }
  return MAZE_ROWS.map((row, y) => {
    if (row.length !== CHASE_COLS) {
      throw new Error(`Maze row ${y} must have length ${CHASE_COLS}.`);
    }
    return [...row].map((ch) => ch === '#');
  });
}

export const CHASE_MAZE_WALLS: readonly (readonly boolean[])[] = buildWalls();

export function isWalkableMazeTile(
  walls: readonly (readonly boolean[])[],
  x: number,
  y: number,
): boolean {
  if (y < 0 || y >= walls.length) return false;
  const row = walls[y];
  if (row === undefined || x < 0 || x >= row.length) return false;
  return row[x] === false;
}

function manhattan(a: GridPoint, b: GridPoint): number {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
}

function distance(a: FloatPos, b: FloatPos): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.hypot(dx, dy);
}

function getBestStrength(context: MinigameContext): number {
  let best = 0;
  for (const id of context.memberIds) {
    const stats = context.stats[id];
    if (stats !== undefined && stats.strength > best) {
      best = stats.strength;
    }
  }
  return best > 0 ? best : 5;
}

function findNextStepToward(
  walls: readonly (readonly boolean[])[],
  from: GridPoint,
  goal: GridPoint,
  avoidTiles: ReadonlySet<string>,
): GridPoint {
  if (from.x === goal.x && from.y === goal.y) return from;

  const rows = walls.length;
  const cols = walls[0]?.length ?? 0;
  const toKey = (x: number, y: number): number => y * cols + x;

  const visited = new Uint8Array(rows * cols);
  const parent = new Int32Array(rows * cols).fill(-1);
  const queue: number[] = [];

  const startKey = toKey(from.x, from.y);
  const goalKey = toKey(goal.x, goal.y);
  visited[startKey] = 1;
  queue.push(startKey);

  let found = false;
  let head = 0;

  while (head < queue.length) {
    const current = queue[head];
    head += 1;
    if (current === undefined) break;
    if (current === goalKey) {
      found = true;
      break;
    }

    const cx = current % cols;
    const cy = Math.floor(current / cols);

    for (const dir of CARDINAL_DIRS) {
      const vec = DIR_VEC[dir];
      const nx = cx + vec.x;
      const ny = cy + vec.y;
      if (!isWalkableMazeTile(walls, nx, ny)) continue;

      const nk = toKey(nx, ny);
      if (visited[nk] === 1) continue;
      // Vermeide belegte Nachbarkacheln anderer Streifen (außer beim direkten Ziel)
      if (nk !== goalKey && avoidTiles.has(`${nx},${ny}`)) continue;

      visited[nk] = 1;
      parent[nk] = current;
      queue.push(nk);
    }
  }

  if (!found) {
    // Fallback ohne avoidTiles-Filter, damit keine Streife jemals stecken bleibt
    if (avoidTiles.size > 0) {
      return findNextStepToward(walls, from, goal, new Set());
    }
    return from;
  }

  let cursor = goalKey;
  while (parent[cursor] !== undefined && parent[cursor] !== -1 && parent[cursor] !== startKey) {
    const p = parent[cursor];
    if (p === undefined) break;
    cursor = p;
  }

  return {
    x: cursor % cols,
    y: Math.floor(cursor / cols),
  };
}

export function createPoliceChaseState(context: MinigameContext): PoliceChaseState {
  const rng = createRng(context.seed);
  const rawDifficulty = context.difficulty ?? 1;
  const difficulty = Number.isFinite(rawDifficulty)
    ? Math.max(1, Math.min(3, Math.round(rawDifficulty)))
    : 1;
  const heat = Number.isFinite(context.heat)
    ? Math.min(100, Math.max(0, context.heat))
    : 0;
  const strength = getBestStrength(context);

  const exitTile =
    EXIT_CANDIDATES[rng.nextInt(0, EXIT_CANDIDATES.length - 1)] ??
    { x: 23, y: 1 };

  const copCount = difficulty === 1 ? 2 : difficulty === 2 ? 3 : 4;
  const baseCopSpeed = difficulty === 1 ? 3.35 : difficulty === 2 ? 3.95 : 4.4;
  const heatBonus = heat * 0.004;
  const playerSpeed = Math.min(6.2, 5.25 + Math.max(0, strength - 5) * 0.08);

  const candidates: GridPoint[] = [];
  for (let y = 0; y < CHASE_ROWS; y += 1) {
    for (let x = 0; x < CHASE_COLS; x += 1) {
      if (!isWalkableMazeTile(CHASE_MAZE_WALLS, x, y)) continue;
      if (manhattan({ x, y }, START_TILE) < 9) continue;
      if (manhattan({ x, y }, exitTile) < 3) continue;
      candidates.push({ x, y });
    }
  }

  // Deterministischer Shuffle für abwechslungsreiche Verfolger-Starts
  for (let i = candidates.length - 1; i > 0; i -= 1) {
    const j = rng.nextInt(0, i);
    const a = candidates[i];
    const b = candidates[j];
    if (a !== undefined && b !== undefined) {
      candidates[i] = b;
      candidates[j] = a;
    }
  }

  const cops: ChaseCop[] = [];
  for (let i = 0; i < copCount; i += 1) {
    const spawn =
      candidates.find((cand) =>
        cops.every((existing) => manhattan(existing.targetTile, cand) >= 4),
      ) ??
      candidates[i] ?? { x: 11, y: 5 };

    cops.push({
      id: `chase_cop_${i + 1}`,
      pos: { x: spawn.x, y: spawn.y },
      dir: 'left',
      targetTile: spawn,
      speedTilesPerSec: baseCopSpeed + heatBonus + (i % 2 === 0 ? 0.15 : -0.1),
      phase: i * 1.9,
    });
  }

  return {
    status: 'playing',
    seed: context.seed,
    rngState: rng.getState(),
    difficulty,
    heat,
    cols: CHASE_COLS,
    rows: CHASE_ROWS,
    walls: CHASE_MAZE_WALLS,
    playerPos: { x: START_TILE.x, y: START_TILE.y },
    playerSpeedTilesPerSec: playerSpeed,
    playerDir: 'none',
    exitTile,
    cops,
    timeRemainingSec: CHASE_DURATION_SEC,
    durationSec: CHASE_DURATION_SEC,
    elapsedSec: 0,
    lastStepFlashSec: 0,
  };
}

function advancePlayer(
  state: PoliceChaseState,
  inputDir: MoveDir,
  dtSec: number,
): { readonly pos: FloatPos; readonly dir: MoveDir } {
  if (inputDir === 'none') {
    return { pos: state.playerPos, dir: state.playerDir };
  }

  const step = state.playerSpeedTilesPerSec * dtSec;
  const vec = DIR_VEC[inputDir];
  let nx = state.playerPos.x;
  let ny = state.playerPos.y;
  const tileX = Math.round(nx);
  const tileY = Math.round(ny);

  // Sanfte Kurven-Ausrichtung zur Gangmitte, damit man an Ecken nie hängenbleibt
  if (vec.x !== 0) {
    const nextCellX = Math.round(nx + vec.x * 0.52);
    if (isWalkableMazeTile(state.walls, nextCellX, tileY)) {
      const diffY = tileY - ny;
      const align = Math.sign(diffY) * Math.min(Math.abs(diffY), step * 1.25);
      ny += align;
      nx += vec.x * step;
    } else {
      const clampedX = vec.x > 0 ? Math.min(tileX, nx + vec.x * step) : Math.max(tileX, nx + vec.x * step);
      nx = clampedX;
    }
  } else if (vec.y !== 0) {
    const nextCellY = Math.round(ny + vec.y * 0.52);
    if (isWalkableMazeTile(state.walls, tileX, nextCellY)) {
      const diffX = tileX - nx;
      const align = Math.sign(diffX) * Math.min(Math.abs(diffX), step * 1.25);
      nx += align;
      ny += vec.y * step;
    } else {
      const clampedY = vec.y > 0 ? Math.min(tileY, ny + vec.y * step) : Math.max(tileY, ny + vec.y * step);
      ny = clampedY;
    }
  }

  return {
    pos: {
      x: Math.max(0.5, Math.min(state.cols - 1.5, nx)),
      y: Math.max(0.5, Math.min(state.rows - 1.5, ny)),
    },
    dir: inputDir,
  };
}

function advanceCops(
  state: PoliceChaseState,
  playerPos: FloatPos,
  dtSec: number,
): readonly ChaseCop[] {
  const playerTile: GridPoint = {
    x: Math.round(playerPos.x),
    y: Math.round(playerPos.y),
  };

  const occupied = new Set<string>(
    state.cops.map((c) => `${c.targetTile.x},${c.targetTile.y}`),
  );

  return state.cops.map((cop) => {
    let target = cop.targetTile;
    let cx = cop.pos.x;
    let cy = cop.pos.y;
    let dir = cop.dir;
    let remaining = cop.speedTilesPerSec * dtSec;

    // Ziehe exakt entlang der Kachel-Mitten (kein Schneiden durch Wände)
    let safety = 0;
    while (remaining > 0 && safety < 3) {
      safety += 1;
      const dx = target.x - cx;
      const dy = target.y - cy;
      const dist = Math.hypot(dx, dy);

      if (dist <= remaining) {
        cx = target.x;
        cy = target.y;
        remaining -= dist;

        occupied.delete(`${target.x},${target.y}`);
        const nextTile = findNextStepToward(state.walls, target, playerTile, occupied);
        occupied.add(`${nextTile.x},${nextTile.y}`);

        if (nextTile.x > target.x) dir = 'right';
        else if (nextTile.x < target.x) dir = 'left';
        else if (nextTile.y > target.y) dir = 'down';
        else if (nextTile.y < target.y) dir = 'up';

        if (nextTile.x === target.x && nextTile.y === target.y) {
          break;
        }
        target = nextTile;
      } else {
        cx += (dx / dist) * remaining;
        cy += (dy / dist) * remaining;
        remaining = 0;
      }
    }

    return {
      ...cop,
      pos: { x: cx, y: cy },
      dir,
      targetTile: target,
    };
  });
}

export function stepPoliceChase(
  state: PoliceChaseState,
  inputDir: MoveDir,
  rawDtSec: number,
): PoliceChaseState {
  const dtSec = Number.isFinite(rawDtSec)
    ? Math.min(Math.max(0, rawDtSec), MAX_CHASE_DT_SEC)
    : 0;

  if (state.status !== 'playing') {
    return {
      ...state,
      elapsedSec: state.elapsedSec + dtSec,
      lastStepFlashSec: Math.max(0, state.lastStepFlashSec - dtSec),
    };
  }

  const nextTime = Math.max(0, state.timeRemainingSec - dtSec);
  const movedPlayer = advancePlayer(state, inputDir, dtSec);
  const nextCops = advanceCops(state, movedPlayer.pos, dtSec);

  const reachedExit =
    distance(movedPlayer.pos, state.exitTile) <= EXIT_DISTANCE_TILES;
  const caught = nextCops.some(
    (cop) => distance(cop.pos, movedPlayer.pos) <= CATCH_DISTANCE_TILES,
  );

  let nextStatus: PoliceChaseStatus = 'playing';
  if (reachedExit) {
    nextStatus = 'escaped';
  } else if (caught || nextTime <= 0) {
    nextStatus = 'busted';
  }

  return {
    ...state,
    status: nextStatus,
    playerPos: movedPlayer.pos,
    playerDir: movedPlayer.dir,
    cops: nextCops,
    timeRemainingSec: nextTime,
    elapsedSec: state.elapsedSec + dtSec,
    lastStepFlashSec: nextStatus !== 'playing' ? 0.45 : Math.max(0, state.lastStepFlashSec - dtSec),
  };
}

export function toPoliceChaseResult(state: PoliceChaseState): MinigameResult {
  if (state.status === 'playing') {
    throw new Error('Cannot build MinigameResult while police_chase is still playing.');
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
    heatDelta: 8,
    triggeredFlags: ['caught_in_chase'],
  };
}
