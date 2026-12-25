import { describe, expect, it } from 'vitest';
import {
  DAILY_AP_BASE,
  INSPECTION_COOLDOWN_STEPS,
  NIGHT_RETREAT_HEAT_PENALTY,
  RAID_POST_ESCAPE_HEAT,
} from '../src/engine/balance.ts';
import { DEFAULT_CITY_GRID, samePos } from '../src/engine/grid.ts';
import { computeRoutePreview } from '../src/engine/pathfinding.ts';
import {
  endDay,
  getVisionCone,
  resolveCheckpoint,
  resolveRaidOutcome,
  simulateMovement,
  spawnPoliceUnits,
  type PatrolStepState,
  type PoliceUnit,
} from '../src/engine/police.ts';
import { createRng } from '../src/engine/rng.ts';

describe('vision cones, click-routing preview & police interrupts', () => {
  it('stops vision cones at buildings and does not penetrate alleys', () => {
    // Streife bei (3, 2) schaut nach Süden in Richtung Gasse (3, 3) -> darf Gasse nicht aufdecken
    const unitLookingIntoAlley: PoliceUnit = {
      id: 'patrol_1',
      kind: 'patrol',
      pos: { x: 3, y: 2 },
      dir: 'S',
      cooldownSteps: 0,
      isRevealed: true,
    };
    expect(getVisionCone(DEFAULT_CITY_GRID, unitLookingIntoAlley, 80)).toEqual([]);

    // Streife bei (3, 2) schaut nach Osten entlang Hauptstraße y=2
    const unitAlongRoad: PoliceUnit = {
      id: 'patrol_2',
      kind: 'patrol',
      pos: { x: 3, y: 2 },
      dir: 'E',
      cooldownSteps: 0,
      isRevealed: true,
    };
    expect(getVisionCone(DEFAULT_CITY_GRID, unitAlongRoad, 80)).toEqual([
      { x: 4, y: 2 },
      { x: 5, y: 2 },
      { x: 6, y: 2 },
      { x: 7, y: 2 },
    ]);
  });

  it('hides unrevealed undercover vision cones while marking ? position in preview', () => {
    const undercover: PoliceUnit = {
      id: 'undercover_1',
      kind: 'undercover',
      pos: { x: 6, y: 7 },
      dir: 'W',
      cooldownSteps: 0,
      isRevealed: false,
    };

    const preview = computeRoutePreview(
      DEFAULT_CITY_GRID,
      { x: 2, y: 7 },
      { x: 6, y: 7 },
      {
        transport: 'on_foot',
        policeUnits: [undercover],
        heat: 50,
      },
    );

    expect(preview.reachable).toBe(true);
    const tileAtUndercover = preview.tiles.find((t) =>
      samePos(t.pos, undercover.pos),
    );
    const earlierRoadTile = preview.tiles.find((t) => samePos(t.pos, { x: 4, y: 7 }));
    expect(tileAtUndercover?.danger).toBe('undercover_unknown');
    expect(earlierRoadTile?.danger).toBe('safe');
  });

  it('interrupts immediately on street intercept and applies cooldown after bribe', () => {
    const rng = createRng(1993);
    const cop: PoliceUnit = {
      id: 'patrol_1',
      kind: 'patrol',
      pos: { x: 3, y: 11 },
      dir: 'W',
      cooldownSteps: 0,
      isRevealed: true,
    };

    const state: PatrolStepState = {
      pos: { x: 2, y: 11 },
      apRemaining: DAILY_AP_BASE,
      carStepBuffer: 0,
      heat: 25,
      transport: 'on_foot',
      hasPoliceScanner: false,
      fakePassDurability: 2,
      cash: 1000,
      policeUnits: [cop],
      crimeAlert: null,
    };

    const path = [
      { x: 3, y: 11 },
      { x: 4, y: 11 },
      { x: 5, y: 11 },
    ];

    const move1 = simulateMovement(DEFAULT_CITY_GRID, state, path, rng);
    expect(move1.status).toBe('interrupted');
    expect(move1.traversedPath).toEqual([{ x: 3, y: 11 }]);
    expect(move1.remainingPath).toEqual([
      { x: 4, y: 11 },
      { x: 5, y: 11 },
    ]);
    expect(move1.interrupt?.reason).toBe('intercept');

    if (move1.interrupt === undefined) {
      throw new Error('Expected interrupt.');
    }

    const bribeChoice = move1.interrupt.options.find((o) => o.choice === 'bribe');
    expect(bribeChoice?.enabled).toBe(true);

    const resolved = resolveCheckpoint(move1.state, move1.interrupt, 'bribe', rng);
    expect(resolved.outcome).toBe('cleared');
    expect(resolved.state.cash).toBeLessThan(state.cash);
    expect(resolved.state.cash).toBeGreaterThanOrEqual(0);
    expect(resolved.state.policeUnits[0]?.cooldownSteps).toBe(
      INSPECTION_COOLDOWN_STEPS,
    );

    // Restweg läuft ohne sofortige erneute Blockade derselben Streife weiter
    const move2 = simulateMovement(
      DEFAULT_CITY_GRID,
      resolved.state,
      move1.remainingPath,
      rng,
    );
    expect(move2.status).toBe('arrived');
  });

  it('prevents softlocks on AP=0 outside hideout and resolves raid escape cleanly', () => {
    const rng = createRng(77);
    const units = spawnPoliceUnits(DEFAULT_CITY_GRID, 75, rng);

    const strandedState: PatrolStepState = {
      pos: DEFAULT_CITY_GRID.locations.bank.pos,
      apRemaining: 0,
      carStepBuffer: 0,
      heat: 40,
      transport: 'on_foot',
      hasPoliceScanner: false,
      fakePassDurability: 1,
      cash: 500,
      policeUnits: units,
      crimeAlert: null,
    };

    const nextDayRes = endDay(DEFAULT_CITY_GRID, strandedState, 1, false, rng);
    expect(nextDayRes.retreatedToHideout).toBe(true);
    expect(nextDayRes.state.pos).toEqual(DEFAULT_CITY_GRID.locations.hideout.pos);
    expect(nextDayRes.state.apRemaining).toBe(DAILY_AP_BASE);
    // 40 + 5 (Nacht-Rückzug) - 10 (ruhiger Tag) = 35
    expect(nextDayRes.state.heat).toBe(40 + NIGHT_RETREAT_HEAT_PENALTY - 10);

    const raidTransition = endDay(
      DEFAULT_CITY_GRID,
      { ...strandedState, heat: 97 },
      2,
      true,
      rng,
    );
    expect(raidTransition.raidTriggered).toBe(true);

    const postRaid = resolveRaidOutcome(DEFAULT_CITY_GRID, raidTransition.state, true, rng);
    expect(postRaid.heat).toBe(RAID_POST_ESCAPE_HEAT);
    expect(postRaid.pos).toEqual(DEFAULT_CITY_GRID.locations.hideout.pos);
  });
});
