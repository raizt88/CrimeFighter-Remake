import { describe, expect, it } from 'vitest';
import {
  advanceSessionMovementStep,
  applySessionMinigameResult,
  createGameSession,
  endSessionDay,
  getActiveOffers,
  previewSessionRoute,
  resolveLocationById,
  resolveSessionCheckpoint,
  startSessionOpportunity,
  startSessionRoute,
} from '../src/engine/gameSession.ts';
import { DEFAULT_CITY_GRID, samePos } from '../src/engine/grid.ts';
import type { PoliceUnit } from '../src/engine/police.ts';

describe('headless game session controller', () => {
  it('initializes deterministically for identical seeds and previews safe routes', () => {
    const a = createGameSession(1993);
    const b = createGameSession(1993);

    expect(a.patrol.policeUnits).toEqual(b.patrol.policeUnits);
    expect(getActiveOffers(a).map((o) => o.opportunityId)).toEqual(
      getActiveOffers(b).map((o) => o.opportunityId),
    );

    const kioskPos = DEFAULT_CITY_GRID.locations.kiosk.pos;
    const preview = previewSessionRoute(a, kioskPos, true);
    expect(preview.reachable).toBe(true);
    expect(preview.apCost).toBeGreaterThan(0);
    expect(preview.apCost).toBeLessThanOrEqual(a.patrol.apRemaining);
  });

  it('rejects unreachable tiles and unaffordable routes without mutating phase', () => {
    const session = createGameSession(1993);
    const buildingBlocked = startSessionRoute(session, { x: 0, y: 0 }, true);
    expect(buildingBlocked.phase).toBe('planning');
    expect(buildingBlocked.pendingPath).toEqual([]);

    const lowAp = {
      ...session,
      patrol: { ...session.patrol, apRemaining: 1 },
    };
    const tooFar = startSessionRoute(
      lowAp,
      DEFAULT_CITY_GRID.locations.bank.pos,
      true,
    );
    expect(tooFar.phase).toBe('planning');
    expect(tooFar.lastNotice).toContain('Nicht genug AP');
  });

  it('stops on police intercept and resumes movement after bribe', () => {
    const base = createGameSession(1993);
    const cop: PoliceUnit = {
      id: 'patrol_block',
      kind: 'patrol',
      pos: { x: 3, y: 11 },
      dir: 'W',
      cooldownSteps: 0,
      isRevealed: true,
    };

    const rigged = {
      ...base,
      patrol: {
        ...base.patrol,
        pos: { x: 2, y: 11 },
        cash: 1000,
        heat: 20,
        policeUnits: [cop],
      },
    };

    let state = startSessionRoute(rigged, { x: 5, y: 11 }, false);
    expect(state.phase).toBe('moving');

    state = advanceSessionMovementStep(state);
    expect(state.phase).toBe('interrupt');
    expect(state.activeInterrupt?.reason).toBe('intercept');

    state = resolveSessionCheckpoint(state, 'bribe');
    expect(state.activeInterrupt).toBeNull();
    expect(state.patrol.cash).toBeLessThan(1000);
    expect(state.phase).toBe('moving');

    for (let i = 0; i < 6 && state.phase === 'moving'; i += 1) {
      state = advanceSessionMovementStep(state);
    }
    expect(state.phase).toBe('planning');
    expect(samePos(state.patrol.pos, { x: 5, y: 11 })).toBe(true);
  });

  it('starts safe_crack at an active offer location, applies validated result, and rotates board', () => {
    const base = createGameSession(1993);
    const firstOffer = getActiveOffers(base)[0];
    expect(firstOffer).toBeDefined();
    if (firstOffer === undefined) return;

    const targetLoc = resolveLocationById(
      base.grid,
      firstOffer.opportunity.location,
    );
    expect(targetLoc).toBeDefined();
    if (targetLoc === undefined) return;

    const atTarget = {
      ...base,
      patrol: { ...base.patrol, pos: targetLoc.pos },
    };

    const started = startSessionOpportunity(atTarget, firstOffer.opportunityId);
    expect(started.phase).toBe('minigame');
    expect(started.activeMinigame?.minigameId).toBe('safe_crack');

    // Ungültige Ergebnisse mit negativem Geld werden durch minigameResultSchema geblockt
    expect(() =>
      applySessionMinigameResult(started, {
        outcome: 'success',
        lootCash: -50,
        isMarkedCash: false,
        heatDelta: 0,
      }),
    ).toThrow();

    const completed = applySessionMinigameResult(started, {
      outcome: 'success',
      lootCash: 500,
      isMarkedCash: false,
      heatDelta: 3,
    });

    expect(completed.phase).toBe('planning');
    expect(completed.activeMinigame).toBeNull();
    expect(completed.committedCrimeToday).toBe(true);
    expect(completed.patrol.crimeAlert?.pos).toEqual(targetLoc.pos);
    expect(completed.patrol.heat).toBeGreaterThan(0);
    expect(completed.patrol.cash + completed.markedCash).toBeGreaterThan(
      base.patrol.cash,
    );
    expect(completed.board.completedIds).toContain(firstOffer.opportunityId);
  });

  it('handles day limit game_over and night retreat penalty cleanly', () => {
    const away = {
      ...createGameSession(1993),
      patrol: {
        ...createGameSession(1993).patrol,
        pos: DEFAULT_CITY_GRID.locations.pub.pos,
        heat: 20,
      },
    };

    const nextDay = endSessionDay(away);
    expect(nextDay.day).toBe(2);
    expect(samePos(nextDay.patrol.pos, DEFAULT_CITY_GRID.locations.hideout.pos)).toBe(true);
    // 20 + 5 (Nacht-Rückzug) - 10 (ruhiger Tag) = 15
    expect(nextDay.patrol.heat).toBe(15);

    const finalDay = endSessionDay({ ...nextDay, day: nextDay.maxDays });
    expect(finalDay.phase).toBe('game_over');
    expect(finalDay.endReason).toBe('day_limit');
  });

  it('adds +5 heat only once when fake_pass fails into a chase', () => {
    const base = createGameSession(1993);
    const cop: PoliceUnit = {
      id: 'patrol_pass',
      kind: 'patrol',
      pos: { x: 3, y: 11 },
      dir: 'W',
      cooldownSteps: 0,
      isRevealed: true,
    };

    const rigged = {
      ...base,
      patrol: {
        ...base.patrol,
        pos: { x: 2, y: 11 },
        heat: 55,
        fakePassDurability: 1,
        policeUnits: [cop],
      },
    };

    let state = startSessionRoute(rigged, { x: 4, y: 11 }, false);
    state = advanceSessionMovementStep(state);
    expect(state.phase).toBe('interrupt');

    // Suche deterministisch einen rngState, bei dem fake_pass fehlschlägt (< chance wird verfehlt)
    let failedPass = state;
    for (let s = 1; s < 50; s += 1) {
      const candidate = resolveSessionCheckpoint({ ...state, rngState: s }, 'fake_pass');
      if (candidate.lastNotice?.includes('Pass aufgeflogen')) {
        failedPass = candidate;
        break;
      }
    }

    expect(failedPass.lastNotice).toContain('Pass aufgeflogen');
    expect(failedPass.patrol.heat).toBe(60);
  });
});
