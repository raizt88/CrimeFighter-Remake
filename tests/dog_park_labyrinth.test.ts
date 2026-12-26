import { describe, expect, it } from 'vitest';
import type { MinigameContext } from '../src/contracts/minigame.ts';
import { minigameResultSchema } from '../src/data/opportunity.schema.ts';
import {
  abortDogPark,
  BASE_TREATS,
  createDogParkState,
  dropTreat,
  getGuardVisionTiles,
  isWalkableParkTile,
  PARK_COLS,
  PARK_HEDGES,
  PARK_ROWS,
  POUCH_BONUS_TREATS,
  stepDogPark,
  toDogParkResult,
} from '../src/minigames/dog_park_labyrinth/logic.ts';

function makeContext(overrides?: Partial<MinigameContext>): MinigameContext {
  return {
    memberIds: ['boss'],
    stats: { boss: { strength: 5, intelligence: 6, brutality: 4 } },
    itemIds: [],
    perkIds: [],
    heat: 10,
    seed: 1993,
    difficulty: 2,
    ...overrides,
  };
}

describe('dog_park_labyrinth headless logic', () => {
  it('connects entrance to poodle and grants bonus treats for treat_pouch', () => {
    const base = createDogParkState(makeContext());
    const withPouch = createDogParkState(makeContext({ itemIds: ['treat_pouch'] }));

    expect(base.cols).toBe(PARK_COLS);
    expect(base.rows).toBe(PARK_ROWS);
    expect(base.treatsLeft).toBe(BASE_TREATS);
    expect(withPouch.treatsLeft).toBe(BASE_TREATS + POUCH_BONUS_TREATS);
    expect(isWalkableParkTile(PARK_HEDGES, base.exitTile.x, base.exitTile.y)).toBe(true);
    expect(
      isWalkableParkTile(
        PARK_HEDGES,
        Math.round(base.poodlePos.x),
        Math.round(base.poodlePos.y),
      ),
    ).toBe(true);

    const visited = new Set<string>([`${base.exitTile.x},${base.exitTile.y}`]);
    const queue = [{ x: base.exitTile.x, y: base.exitTile.y }];
    while (queue.length > 0) {
      const cur = queue.shift();
      if (!cur) break;
      for (const [dx, dy] of [[0, -1], [1, 0], [0, 1], [-1, 0]] as const) {
        const nx = cur.x + dx;
        const ny = cur.y + dy;
        const key = `${nx},${ny}`;
        if (isWalkableParkTile(PARK_HEDGES, nx, ny) && !visited.has(key)) {
          visited.add(key);
          queue.push({ x: nx, y: ny });
        }
      }
    }
    expect(visited.has(`${Math.round(base.poodlePos.x)},${Math.round(base.poodlePos.y)}`)).toBe(
      true,
    );
    for (const guard of base.guards) {
      for (const wp of guard.patrolPoints) {
        expect(isWalkableParkTile(PARK_HEDGES, wp.x, wp.y)).toBe(true);
        expect(visited.has(`${wp.x},${wp.y}`)).toBe(true);
      }
    }
  });

  it('drops treats, stops guards from seeing while sniffing, and succeeds on exit with poodle', () => {
    const base = createDogParkState(makeContext());
    const dropped = dropTreat(base);
    expect(dropped.treatsLeft).toBe(base.treatsLeft - 1);
    expect(dropped.droppedTreat).not.toBeNull();

    const g0 = base.guards[0];
    expect(g0).toBeDefined();
    if (!g0) return;
    expect(getGuardVisionTiles(PARK_HEDGES, { ...g0, sniffTimerSec: 1.5 })).toEqual([]);

    const pickedUp = stepDogPark(
      { ...base, guards: [], playerPos: { ...base.poodlePos } },
      'none',
      0.04,
    );
    expect(pickedUp.hasPoodle).toBe(true);

    const escapedWithDog = stepDogPark(
      { ...pickedUp, guards: [], playerPos: { x: base.exitTile.x, y: base.exitTile.y } },
      'none',
      0.04,
    );
    expect(escapedWithDog.status).toBe('success');
    const result = minigameResultSchema.parse(toDogParkResult(escapedWithDog));
    expect(result.outcome).toBe('success');

    // Pudel folgt um Hecken herum per BFS ohne durch Wände zu clippen
    const wallFollow = stepDogPark(
      {
        ...base,
        guards: [],
        hasPoodle: true,
        poodlePos: { x: 2, y: 1 },
        playerPos: { x: 2, y: 3 },
      },
      'none',
      0.05,
    );
    expect(
      isWalkableParkTile(
        PARK_HEDGES,
        Math.round(wallFollow.poodlePos.x),
        Math.round(wallFollow.poodlePos.y),
      ),
    ).toBe(true);
  });

  it('supports clean abort and busts on timeout', () => {
    const base = createDogParkState(makeContext());
    expect(() => toDogParkResult(base)).toThrow();

    const aborted = abortDogPark(base);
    expect(minigameResultSchema.parse(toDogParkResult(aborted)).outcome).toBe('escaped');

    const timedOut = stepDogPark({ ...base, timeRemainingSec: 0.01, guards: [] }, 'none', 0.05);
    expect(timedOut.status).toBe('busted');
    expect(minigameResultSchema.parse(toDogParkResult(timedOut)).outcome).toBe('busted');
  });
});
