import { describe, expect, it } from 'vitest';
import { OPPORTUNITY_CATALOG } from '../src/data/catalog.ts';
import { opportunitySchema } from '../src/data/opportunity.schema.ts';
import {
  advanceOpportunityDay,
  createOpportunityBoard,
  DYNAMIC_SLOTS_MAX,
  getActiveOpportunityDetails,
  markOpportunityCompleted,
  requestCustomTip,
  resolveOpportunityOutcome,
  setBoardMode,
} from '../src/engine/opportunityManager.ts';
import { createRng } from '../src/engine/rng.ts';

describe('OpportunityManager headless rotation & modes', () => {
  it('filters v0.1 offers dynamically and rotates on schedule', () => {
    const rng = createRng(101);
    const board1 = createOpportunityBoard(
      OPPORTUNITY_CATALOG,
      { mode: 'dynamic', activeVersion: 'v0.1', startDay: 1 },
      rng,
    );

    expect(board1.activeOffers.length).toBe(DYNAMIC_SLOTS_MAX);
    expect(board1.activeOffers.some((o) => o.opportunityId === 'vip_dog')).toBe(false);

    const day2 = advanceOpportunityDay(board1, OPPORTUNITY_CATALOG, 2, rng);
    expect(day2.activeOffers.length).toBe(DYNAMIC_SLOTS_MAX);

    const day3 = advanceOpportunityDay(day2, OPPORTUNITY_CATALOG, 3, rng);
    expect(day3.activeOffers.length).toBe(DYNAMIC_SLOTS_MAX);
    expect(day3.nextRotationDay).toBe(5);
  });

  it('unlocks v0.2 opportunities and toggles cleanly between dynamic and free map', () => {
    const rng = createRng(202);
    const dynamicV02 = createOpportunityBoard(
      OPPORTUNITY_CATALOG,
      { mode: 'dynamic', activeVersion: 'v0.2', startDay: 1 },
      rng,
    );
    expect(dynamicV02.activeOffers.length).toBe(DYNAMIC_SLOTS_MAX);

    const freeV02 = setBoardMode(dynamicV02, OPPORTUNITY_CATALOG, 'free', rng);
    expect(freeV02.mode).toBe('free');
    expect(freeV02.activeOffers.length).toBe(OPPORTUNITY_CATALOG.length);
    expect(freeV02.activeOffers.some((o) => o.opportunityId === 'vip_dog')).toBe(true);

    const backToDynamic = setBoardMode(freeV02, OPPORTUNITY_CATALOG, 'dynamic', rng);
    expect(backToDynamic.mode).toBe('dynamic');
    expect(backToDynamic.activeOffers.length).toBe(DYNAMIC_SLOTS_MAX);
  });

  it('supports bartender custom tips without allowing negative cash', () => {
    const rng = createRng(303);
    const board = createOpportunityBoard(
      OPPORTUNITY_CATALOG,
      { mode: 'dynamic', activeVersion: 'v0.2', startDay: 1 },
      rng,
    );

    const activeIds = new Set(board.activeOffers.map((o) => o.opportunityId));
    const missing = OPPORTUNITY_CATALOG.find((op) => !activeIds.has(op.id));
    expect(missing).toBeDefined();
    if (missing === undefined) return;

    expect(() =>
      requestCustomTip(board, OPPORTUNITY_CATALOG, missing.id, 10),
    ).toThrow();

    const tipRes = requestCustomTip(board, OPPORTUNITY_CATALOG, missing.id, 1000);
    expect(tipRes.remainingCash).toBe(1000 - tipRes.costPaid);
    expect(tipRes.remainingCash).toBeGreaterThanOrEqual(0);
    expect(
      tipRes.board.activeOffers.some(
        (o) => o.opportunityId === missing.id && o.isCustomTip,
      ),
    ).toBe(true);

    const details = getActiveOpportunityDetails(tipRes.board, OPPORTUNITY_CATALOG);
    expect(details.length).toBe(DYNAMIC_SLOTS_MAX);

    const afterDone = markOpportunityCompleted(
      tipRes.board,
      OPPORTUNITY_CATALOG,
      missing.id,
      rng,
    );
    expect(afterDone.completedIds).toContain(missing.id);
    expect(afterDone.activeOffers.length).toBe(DYNAMIC_SLOTS_MAX);
  });

  it('resolves deterministic twists and accepts negative heat outcomes (press leak)', () => {
    const vipDog = OPPORTUNITY_CATALOG.find((op) => op.id === 'vip_dog');
    expect(vipDog).toBeDefined();
    if (vipDog === undefined) return;

    const a = resolveOpportunityOutcome(vipDog, 'ransom', createRng(555));
    const b = resolveOpportunityOutcome(vipDog, 'ransom', createRng(555));
    expect(a).toEqual(b);

    const cityCouncilSchemaParsed = opportunitySchema.parse({
      id: 'council_secret',
      title: 'Stadtrat-Toupet',
      location: 'golf_course',
      minigameId: 'golf_chase',
      minVersion: 'v0.4',
      durationDays: 2,
      outcomes: [
        { type: 'press_leak', cash: 0, isMarkedCash: false, heat: -30, status: 15 },
      ],
    });
    const leak = resolveOpportunityOutcome(
      cityCouncilSchemaParsed,
      'press_leak',
      createRng(1),
    );
    expect(leak.heatDelta).toBe(-30);
  });
});
