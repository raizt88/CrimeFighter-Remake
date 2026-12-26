import { describe, expect, it } from 'vitest';
import {
  advanceSessionMovementStep,
  applySessionMinigameResult,
  createGameSession,
  endSessionDay,
  getActiveOffers,
  previewSessionRoute,
  resolveSessionCheckpoint,
  startSessionOpportunity,
  startSessionRoute,
} from '../src/engine/gameSession.ts';
import {
  DEFAULT_CITY_GRID,
  resolveLocationById,
  samePos,
} from '../src/engine/grid.ts';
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

  it('launches police_chase on failed fake_pass and adds +5 heat only once after escape', () => {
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

    // Suche deterministisch einen rngState, bei dem fake_pass fehlschlägt
    let failedPass = state;
    for (let s = 1; s < 50; s += 1) {
      const candidate = resolveSessionCheckpoint({ ...state, rngState: s }, 'fake_pass');
      if (candidate.phase === 'minigame' && candidate.activeMinigame?.minigameId === 'police_chase') {
        failedPass = candidate;
        break;
      }
    }

    expect(failedPass.phase).toBe('minigame');
    expect(failedPass.activeMinigame?.minigameId).toBe('police_chase');
    expect(failedPass.activeMinigame?.purpose).toBe('checkpoint_escape');
    expect(failedPass.patrol.heat).toBe(60);

    const escaped = applySessionMinigameResult(failedPass, {
      outcome: 'escaped',
      lootCash: 0,
      isMarkedCash: false,
      heatDelta: 0,
    });
    expect(escaped.phase).toBe('planning');
    expect(escaped.patrol.heat).toBe(60);
  });

  it('launches raid police_chase at Heat 100 and handles escape (Heat 65) and bust', () => {
    const base = createGameSession(1993);
    const cop: PoliceUnit = {
      id: 'patrol_raid',
      kind: 'patrol',
      pos: { x: 3, y: 11 },
      dir: 'W',
      cooldownSteps: 0,
      isRevealed: true,
    };
    const highHeat = {
      ...base,
      patrol: {
        ...base.patrol,
        pos: { x: 2, y: 11 },
        heat: 96,
        policeUnits: [cop],
      },
    };

    let state = startSessionRoute(highHeat, { x: 4, y: 11 }, false);
    state = advanceSessionMovementStep(state);
    expect(state.phase).toBe('interrupt');

    // Bei Heat 96 + flee (+5 -> 100) startet direkt EINE Razzia-Verfolgung (difficulty 3)
    const raid = resolveSessionCheckpoint(state, 'flee');
    expect(raid.phase).toBe('minigame');
    expect(raid.activeMinigame?.minigameId).toBe('police_chase');
    expect(raid.activeMinigame?.purpose).toBe('raid');
    expect(raid.activeMinigame?.context.difficulty).toBe(3);

    const escapedRaid = applySessionMinigameResult(raid, {
      outcome: 'escaped',
      lootCash: 0,
      isMarkedCash: false,
      heatDelta: 0,
    });
    expect(escapedRaid.phase).toBe('planning');
    expect(escapedRaid.patrol.heat).toBe(65);
    expect(samePos(escapedRaid.patrol.pos, DEFAULT_CITY_GRID.locations.hideout.pos)).toBe(true);

    const bustedRaid = applySessionMinigameResult(raid, {
      outcome: 'busted',
      lootCash: 0,
      isMarkedCash: false,
      heatDelta: 8,
    });
    expect(bustedRaid.phase).toBe('game_over');
    expect(bustedRaid.endReason).toBe('busted');
  });

  it('launches police_chase with raidAfterDayLimit on final-day night retreat raid', () => {
    const base = createGameSession(1993);
    const finalNight = {
      ...base,
      day: base.maxDays,
      patrol: {
        ...base.patrol,
        pos: DEFAULT_CITY_GRID.locations.bank.pos,
        heat: 97,
      },
    };

    const nightRaid = endSessionDay(finalNight);
    expect(nightRaid.phase).toBe('minigame');
    expect(nightRaid.activeMinigame?.minigameId).toBe('police_chase');
    expect(nightRaid.activeMinigame?.purpose).toBe('raid');
    expect(nightRaid.activeMinigame?.raidAfterDayLimit).toBe(true);

    const survived = applySessionMinigameResult(nightRaid, {
      outcome: 'escaped',
      lootCash: 0,
      isMarkedCash: false,
      heatDelta: 0,
    });
    expect(survived.phase).toBe('game_over');
    expect(survived.endReason).toBe('day_limit');
    expect(survived.patrol.heat).toBe(65);
  });
});
