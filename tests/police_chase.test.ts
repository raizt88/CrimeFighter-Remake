import { describe, expect, it } from 'vitest';
import type { MinigameContext } from '../src/contracts/minigame.ts';
import { minigameResultSchema } from '../src/data/opportunity.schema.ts';
import {
  CHASE_COLS,
  CHASE_DURATION_SEC,
  CHASE_MAZE_WALLS,
  CHASE_ROWS,
  createPoliceChaseState,
  isWalkableMazeTile,
  type PoliceChaseState,
  stepPoliceChase,
  toPoliceChaseResult,
} from '../src/minigames/police_chase/logic.ts';

function makeContext(overrides?: Partial<MinigameContext>): MinigameContext {
  return {
    memberIds: ['boss'],
    stats: {
      boss: { strength: 5, intelligence: 6, brutality: 4 },
    },
    itemIds: [],
    perkIds: [],
    heat: 20,
    seed: 1993,
    difficulty: 1,
    ...overrides,
  };
}

describe('police_chase headless labyrinth logic', () => {
  it('builds a fully connected 25x13 maze and spawns cops well clear of player', () => {
    const state = createPoliceChaseState(makeContext({ difficulty: 3, heat: 100 }));
    expect(state.cols).toBe(CHASE_COLS);
    expect(state.rows).toBe(CHASE_ROWS);
    expect(state.cops.length).toBe(4);
    expect(isWalkableMazeTile(CHASE_MAZE_WALLS, state.playerPos.x, state.playerPos.y)).toBe(true);
    expect(isWalkableMazeTile(CHASE_MAZE_WALLS, state.exitTile.x, state.exitTile.y)).toBe(true);

    // BFS von Spieler-Start muss alle offenen Kacheln inkl. Ausgang erreichen
    const visited = new Set<string>([`${state.playerPos.x},${state.playerPos.y}`]);
    const queue = [{ x: state.playerPos.x, y: state.playerPos.y }];
    let walkableCount = 0;

    for (let y = 0; y < CHASE_ROWS; y += 1) {
      for (let x = 0; x < CHASE_COLS; x += 1) {
        if (isWalkableMazeTile(CHASE_MAZE_WALLS, x, y)) walkableCount += 1;
      }
    }

    while (queue.length > 0) {
      const cur = queue.shift();
      if (cur === undefined) break;
      for (const [dx, dy] of [[0, -1], [1, 0], [0, 1], [-1, 0]] as const) {
        const nx = cur.x + dx;
        const ny = cur.y + dy;
        const key = `${nx},${ny}`;
        if (isWalkableMazeTile(CHASE_MAZE_WALLS, nx, ny) && !visited.has(key)) {
          visited.add(key);
          queue.push({ x: nx, y: ny });
        }
      }
    }

    expect(visited.size).toBe(walkableCount);
    expect(visited.has(`${state.exitTile.x},${state.exitTile.y}`)).toBe(true);

    for (const cop of state.cops) {
      const dist =
        Math.abs(cop.pos.x - state.playerPos.x) +
        Math.abs(cop.pos.y - state.playerPos.y);
      expect(dist).toBeGreaterThanOrEqual(9);
    }
  });

  it('is deterministic for identical seeds and clamps dt spikes + NaN', () => {
    const a = createPoliceChaseState(makeContext({ seed: 404 }));
    const b = createPoliceChaseState(makeContext({ seed: 404 }));
    expect(a).toEqual(b);

    const spiked = stepPoliceChase(a, 'right', 5.0);
    expect(spiked.timeRemainingSec).toBeCloseTo(CHASE_DURATION_SEC - 0.05, 5);

    const nanStep = stepPoliceChase(spiked, 'none', Number.NaN);
    expect(Number.isFinite(nanStep.playerPos.x)).toBe(true);
    expect(Number.isFinite(nanStep.timeRemainingSec)).toBe(true);
    expect(nanStep.timeRemainingSec).toBe(spiked.timeRemainingSec);
  });

  it('returns escaped on reaching exit and throws if result requested while playing', () => {
    const initial = createPoliceChaseState(makeContext({ difficulty: 1 }));
    expect(() => toPoliceChaseResult(initial)).toThrow();

    const nearExit = {
      ...initial,
      playerPos: { x: initial.exitTile.x - 0.2, y: initial.exitTile.y },
      cops: [],
    };
    const escaped = stepPoliceChase(nearExit, 'right', 0.05);
    expect(escaped.status).toBe('escaped');

    const result = minigameResultSchema.parse(toPoliceChaseResult(escaped));
    expect(result.outcome).toBe('escaped');
    expect(result.lootCash).toBe(0);
  });

  it('returns busted on cop catch or timeout', () => {
    const initial = createPoliceChaseState(makeContext({ difficulty: 1 }));
    const caughtState = {
      ...initial,
      cops: initial.cops.slice(0, 1).map((cop) => ({
        ...cop,
        pos: { x: initial.playerPos.x + 0.1, y: initial.playerPos.y },
        targetTile: { x: initial.playerPos.x, y: initial.playerPos.y },
      })),
    };
    const busted = stepPoliceChase(caughtState, 'none', 0.05);
    expect(busted.status).toBe('busted');
    const result = minigameResultSchema.parse(toPoliceChaseResult(busted));
    expect(result.outcome).toBe('busted');
    expect(result.heatDelta).toBeGreaterThan(0);

    const timedOut = stepPoliceChase({ ...initial, timeRemainingSec: 0.01, cops: [] }, 'none', 0.05);
    expect(timedOut.status).toBe('busted');
  });

  it('prevents walking into walls and scales cop count with difficulty', () => {
    const d1 = createPoliceChaseState(makeContext({ difficulty: 1 }));
    const d2 = createPoliceChaseState(makeContext({ difficulty: 2 }));
    const d3 = createPoliceChaseState(makeContext({ difficulty: 3 }));
    expect(d1.cops.length).toBe(2);
    expect(d2.cops.length).toBe(3);
    expect(d3.cops.length).toBe(4);

    let stuck: PoliceChaseState = { ...d1, cops: [] };
    for (let i = 0; i < 20; i += 1) {
      stuck = stepPoliceChase(stuck, 'left', 0.05);
    }
    expect(stuck.playerPos.x).toBe(1);
    expect(stuck.playerPos.y).toBe(11);
  });

  it('pursues the player via multi-step BFS without crossing walls and guards NaN context', () => {
    const nanState = createPoliceChaseState(
      makeContext({ difficulty: Number.NaN, heat: Number.NaN }),
    );
    expect(nanState.difficulty).toBe(1);
    expect(nanState.heat).toBe(0);

    let state = createPoliceChaseState(makeContext({ difficulty: 1 }));
    const cop0 = state.cops[0];
    expect(cop0).toBeDefined();
    if (cop0 === undefined) return;
    const startDist =
      Math.abs(cop0.pos.x - state.playerPos.x) +
      Math.abs(cop0.pos.y - state.playerPos.y);

    for (let i = 0; i < 30 && state.status === 'playing'; i += 1) {
      state = stepPoliceChase(state, 'none', 0.05);
      for (const cop of state.cops) {
        expect(
          isWalkableMazeTile(
            CHASE_MAZE_WALLS,
            Math.round(cop.pos.x),
            Math.round(cop.pos.y),
          ),
        ).toBe(true);
      }
    }

    const afterCop = state.cops[0];
    expect(afterCop).toBeDefined();
    if (afterCop === undefined) return;
    const afterDist =
      Math.abs(afterCop.pos.x - state.playerPos.x) +
      Math.abs(afterCop.pos.y - state.playerPos.y);
    expect(afterDist).toBeLessThan(startDist);
  });
});
