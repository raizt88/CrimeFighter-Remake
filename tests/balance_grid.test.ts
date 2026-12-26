import { describe, expect, it } from 'vitest';
import {
  applyHeatDelta,
  computeNightlyHeatDecay,
  computeRouteApCost,
  DAILY_AP_BASE,
  FAKE_PASS_MAX_HEAT,
  getBribeCost,
  getFakePassSuccessChance,
  getHeatProfile,
  getTilesPerAp,
  getUndercoverRevealDistance,
  GRID_HEIGHT,
  GRID_WIDTH,
  RAID_TRIGGER_HEAT,
} from '../src/engine/balance.ts';
import {
  DEFAULT_CITY_GRID,
  getTilesOfType,
  type LocationId,
} from '../src/engine/grid.ts';
import { computeRoutePreview } from '../src/engine/pathfinding.ts';

describe('18x14 city grid & connectivity', () => {
  it('builds a valid 18x14 grid with all 7 v0.2 locations', () => {
    expect(DEFAULT_CITY_GRID.width).toBe(GRID_WIDTH);
    expect(DEFAULT_CITY_GRID.height).toBe(GRID_HEIGHT);
    expect(DEFAULT_CITY_GRID.tiles.length).toBe(14);
    for (const row of DEFAULT_CITY_GRID.tiles) {
      expect(row.length).toBe(18);
    }

    const ids: readonly LocationId[] = [
      'hideout',
      'pub',
      'weapon_shop',
      'kiosk',
      'bank',
      'dog_park',
      'duds_dave',
    ];
    for (const id of ids) {
      expect(DEFAULT_CITY_GRID.locations[id].id).toBe(id);
    }

    expect(getTilesOfType(DEFAULT_CITY_GRID, 'main_road').length).toBeGreaterThan(20);
    expect(getTilesOfType(DEFAULT_CITY_GRID, 'alley').length).toBeGreaterThan(15);
  });

  it('connects hideout to every location both on foot and by sports car', () => {
    const start = DEFAULT_CITY_GRID.locations.hideout.pos;
    const targets: readonly LocationId[] = [
      'pub',
      'weapon_shop',
      'kiosk',
      'bank',
      'dog_park',
      'duds_dave',
    ];

    for (const id of targets) {
      const targetPos = DEFAULT_CITY_GRID.locations[id].pos;
      const footRoute = computeRoutePreview(DEFAULT_CITY_GRID, start, targetPos, {
        transport: 'on_foot',
      });
      const carRoute = computeRoutePreview(DEFAULT_CITY_GRID, start, targetPos, {
        transport: 'sports_car',
      });

      expect(footRoute.reachable, `Foot route to ${id}`).toBe(true);
      expect(carRoute.reachable, `Car route to ${id}`).toBe(true);
      expect(footRoute.apCost).toBeLessThanOrEqual(DAILY_AP_BASE);
      expect(carRoute.apCost).toBeLessThan(footRoute.apCost);
    }
  });

  it('forbids sports cars inside alleys while allowing pedestrian stealth', () => {
    expect(getTilesPerAp('on_foot', 'alley')).toBe(1);
    expect(getTilesPerAp('sports_car', 'alley')).toBe(0);
    expect(getTilesPerAp('sports_car', 'main_road')).toBe(2);

    const alleyPos = getTilesOfType(DEFAULT_CITY_GRID, 'alley')[0];
    expect(alleyPos).toBeDefined();
    if (alleyPos !== undefined) {
      const carToAlley = computeRoutePreview(
        DEFAULT_CITY_GRID,
        DEFAULT_CITY_GRID.locations.hideout.pos,
        alleyPos,
        { transport: 'sports_car' },
      );
      expect(carToAlley.reachable).toBe(false);
    }

    expect(computeRouteApCost(1, 'sports_car')).toBe(1);
    expect(computeRouteApCost(2, 'sports_car')).toBe(1);
    expect(computeRouteApCost(3, 'sports_car')).toBe(2);
  });
});

describe('heat balancing & escalation rules', () => {
  it('scales patrols, undercover units, and vision range across heat tiers', () => {
    const calm = getHeatProfile(0);
    const watchful = getHeatProfile(25);
    const manhunt = getHeatProfile(55);
    const lockdown = getHeatProfile(85);
    const raid = getHeatProfile(100);

    expect(calm.tier).toBe('calm');
    expect(calm.undercoverCount).toBe(0);
    expect(watchful.undercoverCount).toBe(1);
    expect(manhunt.patrolCount).toBeGreaterThan(calm.patrolCount);
    expect(lockdown.visionRange).toBeGreaterThan(calm.visionRange);
    expect(raid.tier).toBe('raid');
  });

  it('burns fake passes at heat >= 60 and scales undercover reveal distance', () => {
    expect(getFakePassSuccessChance(0, 2)).toBeCloseTo(0.95);
    expect(getFakePassSuccessChance(40, 1)).toBeCloseTo(0.55);
    expect(getFakePassSuccessChance(FAKE_PASS_MAX_HEAT, 2)).toBe(0);
    expect(getFakePassSuccessChance(20, 0)).toBe(0);

    expect(getUndercoverRevealDistance(30, false)).toBe(2);
    expect(getUndercoverRevealDistance(80, false)).toBe(1);
    expect(getUndercoverRevealDistance(80, true)).toBe(Number.POSITIVE_INFINITY);
  });

  it('triggers raid escape at 100 heat and decays faster on quiet days', () => {
    const hit99 = applyHeatDelta(80, 19);
    expect(hit99.heat).toBe(99);
    expect(hit99.raidTriggered).toBe(false);

    const hit100 = applyHeatDelta(85, 30);
    expect(hit100.heat).toBe(RAID_TRIGGER_HEAT);
    expect(hit100.raidTriggered).toBe(true);

    expect(computeNightlyHeatDecay(40, true)).toBe(36);
    expect(computeNightlyHeatDecay(40, false)).toBe(30);
    expect(computeNightlyHeatDecay(2, false)).toBe(0);

    expect(getBribeCost(50, true)).toBeGreaterThan(getBribeCost(50, false));
  });
});
