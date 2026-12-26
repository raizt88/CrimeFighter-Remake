import { describe, expect, it } from 'vitest';
import { OPPORTUNITY_CATALOG } from '../src/data/catalog.ts';
import { HEAT_MAX, HEAT_MIN } from '../src/engine/balance.ts';
import { simulateHeadlessRun } from '../src/engine/simulation.ts';

describe('headless 14-day multi-run simulation invariants', () => {
  it('is 100% deterministic for the same seed', () => {
    const runA = simulateHeadlessRun(202612, 14, OPPORTUNITY_CATALOG, {
      transport: 'on_foot',
      mode: 'dynamic',
    });
    const runB = simulateHeadlessRun(202612, 14, OPPORTUNITY_CATALOG, {
      transport: 'on_foot',
      mode: 'dynamic',
    });

    expect(runA).toEqual(runB);
    expect(runA.finalDay).toBe(15);
    expect(runA.coupsAttempted).toBeGreaterThan(0);
  });

  it('completes 1000 simulated 14-day runs across modes without NaN, negative money, or softlocks', () => {
    let totalCoups = 0;
    let totalInterrupts = 0;
    let totalRaids = 0;

    for (let i = 1; i <= 1000; i += 1) {
      const transport = i % 2 === 0 ? 'sports_car' : 'on_foot';
      const mode = i % 3 === 0 ? 'free' : 'dynamic';
      const summary = simulateHeadlessRun(i * 97, 14, OPPORTUNITY_CATALOG, {
        transport,
        mode,
        activeVersion: 'v0.1',
      });

      expect(summary.finalDay).toBe(15);
      expect(Number.isFinite(summary.finalCash)).toBe(true);
      expect(Number.isFinite(summary.finalMarkedCash)).toBe(true);
      expect(Number.isFinite(summary.finalHeat)).toBe(true);
      expect(Number.isFinite(summary.finalStatus)).toBe(true);

      expect(summary.finalCash).toBeGreaterThanOrEqual(0);
      expect(summary.finalMarkedCash).toBeGreaterThanOrEqual(0);
      expect(summary.finalHeat).toBeGreaterThanOrEqual(HEAT_MIN);
      expect(summary.finalHeat).toBeLessThanOrEqual(HEAT_MAX);
      expect(summary.coupsAttempted).toBeGreaterThan(0);

      totalCoups += summary.coupsAttempted;
      totalInterrupts += summary.interruptsEncountered;
      totalRaids += summary.raidsTriggered;
    }

    expect(totalCoups).toBeGreaterThan(1000);
    expect(totalInterrupts).toBeGreaterThan(0);
    expect(totalRaids).toBeGreaterThanOrEqual(0);
  });

  it('completes 1000 simulated 14-day v0.2 runs including vip_dog without NaN or softlocks', () => {
    let totalCoups = 0;

    for (let i = 1; i <= 1000; i += 1) {
      const transport = i % 2 === 0 ? 'sports_car' : 'on_foot';
      const mode = i % 3 === 0 ? 'free' : 'dynamic';
      const summary = simulateHeadlessRun(i * 131, 14, OPPORTUNITY_CATALOG, {
        transport,
        mode,
        activeVersion: 'v0.2',
      });

      expect(summary.finalDay).toBe(15);
      expect(Number.isFinite(summary.finalCash)).toBe(true);
      expect(Number.isFinite(summary.finalMarkedCash)).toBe(true);
      expect(Number.isFinite(summary.finalHeat)).toBe(true);
      expect(summary.finalCash).toBeGreaterThanOrEqual(0);
      expect(summary.finalMarkedCash).toBeGreaterThanOrEqual(0);
      expect(summary.finalHeat).toBeGreaterThanOrEqual(HEAT_MIN);
      expect(summary.finalHeat).toBeLessThanOrEqual(HEAT_MAX);
      totalCoups += summary.coupsAttempted;
    }

    expect(totalCoups).toBeGreaterThan(1000);
  });
});
