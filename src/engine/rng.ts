/**
 * Deterministischer, serialisierbarer PRNG (Mulberry32) für die Headless-Engine.
 * In `src/engine/` ist `Math.random()` per ESLint gesperrt.
 */
export interface SeededRng {
  /** Liefert eine Zahl im Intervall [0, 1). */
  next(): number;
  /** Liefert eine ganze Zahl im inklusiven Intervall [min, max]. */
  nextInt(min: number, max: number): number;
  /** Aktueller interner Seed-Zustand für JSON-Savegames. */
  getState(): number;
}

export function createRng(initialSeed: number): SeededRng {
  if (!Number.isFinite(initialSeed)) {
    throw new RangeError('RNG seed must be a finite number.');
  }

  let state = initialSeed >>> 0;

  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  const nextInt = (min: number, max: number): number => {
    if (!Number.isInteger(min) || !Number.isInteger(max) || max < min) {
      throw new RangeError(`Invalid integer range [${min}, ${max}].`);
    }
    return min + Math.floor(next() * (max - min + 1));
  };

  return {
    next,
    nextInt,
    getState: (): number => state,
  };
}
