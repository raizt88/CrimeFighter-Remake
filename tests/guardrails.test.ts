import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createRng } from '../src/engine/rng.ts';
import { minigameResultSchema, opportunitySchema } from '../src/data/opportunity.schema.ts';

const opportunitiesDir = path.resolve(import.meta.dirname, '../src/data/opportunities');

describe('guardrails: opportunities JSON validation', () => {
  const files = readdirSync(opportunitiesDir).filter((file) => file.endsWith('.json'));

  it('contains at least one opportunity JSON file', () => {
    expect(files.length).toBeGreaterThan(0);
  });

  it('validates every opportunity file against Zod schema with unique ids', () => {
    const ids = new Set<string>();

    for (const file of files) {
      const raw: unknown = JSON.parse(readFileSync(path.join(opportunitiesDir, file), 'utf8'));
      const parsed = opportunitySchema.parse(raw);

      expect(ids.has(parsed.id), `Duplicate opportunity id "${parsed.id}" in ${file}`).toBe(false);
      ids.add(parsed.id);
    }
  });
});

describe('guardrails: seeded RNG determinism', () => {
  it('reproduces identical sequences for identical seeds', () => {
    const a = createRng(1993);
    const b = createRng(1993);

    const seqA = Array.from({ length: 100 }, () => a.next());
    const seqB = Array.from({ length: 100 }, () => b.next());

    expect(seqA).toEqual(seqB);
    expect(a.getState()).toBe(b.getState());
  });

  it('stays within [0, 1) and inclusive nextInt bounds without NaN', () => {
    const rng = createRng(42);
    for (let i = 0; i < 1000; i += 1) {
      const val = rng.next();
      expect(Number.isFinite(val)).toBe(true);
      expect(val).toBeGreaterThanOrEqual(0);
      expect(val).toBeLessThan(1);

      const roll = rng.nextInt(1, 6);
      expect(Number.isInteger(roll)).toBe(true);
      expect(roll).toBeGreaterThanOrEqual(1);
      expect(roll).toBeLessThanOrEqual(6);
    }
  });

  it('rejects non-finite seeds and invalid ranges', () => {
    expect(() => createRng(Number.NaN)).toThrow(RangeError);
    expect(() => createRng(1).nextInt(5, 2)).toThrow(RangeError);
  });
});

describe('guardrails: minigame result contract invariants', () => {
  it('accepts a valid result and rejects negative cash or NaN', () => {
    expect(() =>
      minigameResultSchema.parse({
        outcome: 'success',
        lootCash: 4500,
        isMarkedCash: true,
        heatDelta: 15,
        triggeredFlags: ['police_chief_dog'],
      }),
    ).not.toThrow();

    expect(() =>
      minigameResultSchema.parse({
        outcome: 'busted',
        lootCash: -10,
        isMarkedCash: false,
        heatDelta: 20,
      }),
    ).toThrow();

    expect(() =>
      minigameResultSchema.parse({
        outcome: 'escaped',
        lootCash: 0,
        isMarkedCash: false,
        heatDelta: Number.NaN,
      }),
    ).toThrow();
  });
});
