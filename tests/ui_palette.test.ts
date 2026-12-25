import { describe, expect, it } from 'vitest';
import {
  computeIntegerCanvasScale,
  createInitialHudSnapshot,
} from '../src/ui/gameSnapshot.ts';
import {
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  MAP_OFFSET_X,
  MAP_OFFSET_Y,
  MAP_PIXEL_HEIGHT,
  MAP_PIXEL_WIDTH,
  NOIR_HEX,
  NOIR_INT,
} from '../src/ui/noirPalette.ts';

describe('ui noir setup guardrails', () => {
  it('defines a fixed 28-color noir palette in sync between hex and int tables', () => {
    const hexEntries = Object.entries(NOIR_HEX);
    expect(hexEntries.length).toBe(28);
    expect(new Set(hexEntries.map(([, hex]) => hex)).size).toBe(28);

    for (const [name, hex] of hexEntries) {
      expect(NOIR_INT[name as keyof typeof NOIR_INT]).toBe(
        Number.parseInt(hex.slice(1), 16),
      );
    }
  });

  it('centers the 18x14 city grid inside 480x270 with exact integer offsets', () => {
    expect(CANVAS_WIDTH).toBe(480);
    expect(CANVAS_HEIGHT).toBe(270);
    expect(Number.isInteger(MAP_OFFSET_X)).toBe(true);
    expect(Number.isInteger(MAP_OFFSET_Y)).toBe(true);
    expect(MAP_OFFSET_X).toBeGreaterThanOrEqual(0);
    expect(MAP_OFFSET_Y).toBeGreaterThanOrEqual(0);
    expect(MAP_OFFSET_X * 2 + MAP_PIXEL_WIDTH).toBe(CANVAS_WIDTH);
    expect(MAP_OFFSET_Y * 2 + MAP_PIXEL_HEIGHT).toBe(CANVAS_HEIGHT);
  });

  it('computes integer scales >= 1 across standard viewports', () => {
    expect(computeIntegerCanvasScale(1920, 1080)).toBe(4);
    expect(computeIntegerCanvasScale(1440, 810)).toBe(3);
    expect(computeIntegerCanvasScale(960, 600)).toBe(2);
    expect(computeIntegerCanvasScale(300, 200)).toBe(1);
    expect(computeIntegerCanvasScale(Number.NaN, 500)).toBe(1);
  });

  it('builds a deterministic initial HUD snapshot from the headless engine', () => {
    const a = createInitialHudSnapshot(1993);
    const b = createInitialHudSnapshot(1993);

    expect(a.policeUnits).toEqual(b.policeUnits);
    expect(a.activeOffers.map((o) => o.opportunityId)).toEqual(
      b.activeOffers.map((o) => o.opportunityId),
    );
    expect(a.cash).toBeGreaterThanOrEqual(0);
    expect(a.heat).toBeGreaterThanOrEqual(0);
    expect(a.heat).toBeLessThanOrEqual(100);
    expect(a.activeOffers.length).toBeGreaterThan(0);
  });
});
