import { describe, expect, it } from 'vitest';
import {
  BIO_STEAK_COST,
  computeLaunderedPayout,
  computeMarkedCashSpendHeat,
  DAILY_AP_BASE,
  FAKE_PASS_MAX_DURABILITY,
  getFakePassPurchaseCost,
  POLICE_SCANNER_COST,
  TREAT_POUCH_COST,
} from '../src/engine/balance.ts';
import {
  advanceSessionMovementStep,
  applySessionMinigameResult,
  applySessionPayment,
  buyBioSteakAtShop,
  buyCustomTipAtPub,
  buyFakePassAtDudsDave,
  buyPoliceScannerAtShop,
  buyTreatPouchAtShop,
  createGameSession,
  endSessionDay,
  feedVipDog,
  fenceVipDogAtPub,
  getActiveOffers,
  getAvailableCustomTips,
  launderMarkedCashAtDudsDave,
  previewSessionRoute,
  resolveSessionCheckpoint,
  resolveVipDogRansom,
  startSessionOpportunity,
  startSessionRoute,
  toggleSessionBoardMode,
} from '../src/engine/gameSession.ts';
import { DEFAULT_CITY_GRID, resolveLocationById, samePos } from '../src/engine/grid.ts';
import { NEWSPAPER_EVENTS } from '../src/engine/newspaper.ts';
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
    const base = createGameSession(1993, { mode: 'free' });
    const firstOffer = getActiveOffers(base).find(
      (entry) => entry.opportunity.minigameId === 'safe_crack',
    );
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

  it('never falls back silently to marked cash and enforces opt-in heat penalty', () => {
    const base = createGameSession(1993, { startingCash: 100 });
    const withMarked = { ...base, markedCash: 2000 };

    const cleanBlocked = applySessionPayment(withMarked, 400, 'clean');
    expect(cleanBlocked.ok).toBe(false);
    expect(cleanBlocked.markedCash).toBe(2000);
    expect(cleanBlocked.heatDelta).toBe(0);

    const markedOk = applySessionPayment(withMarked, 400, 'marked');
    expect(markedOk.ok).toBe(true);
    expect(markedOk.markedCash).toBe(1600);
    expect(markedOk.heatDelta).toBe(computeMarkedCashSpendHeat(400));
    expect(markedOk.patrol.heat).toBe(base.patrol.heat + markedOk.heatDelta);
  });

  it('launders marked cash and sells fake passes at Duds-Dave with raid check on marked spend', () => {
    const base = createGameSession(1993, { startingCash: 200 });
    const elsewhere = launderMarkedCashAtDudsDave({ ...base, markedCash: 1000 });
    expect(elsewhere.markedCash).toBe(1000);

    const atDave = {
      ...base,
      markedCash: 1000,
      patrol: {
        ...base.patrol,
        pos: DEFAULT_CITY_GRID.locations.duds_dave.pos,
        fakePassDurability: 0,
      },
    };

    const badAmount = launderMarkedCashAtDudsDave(atDave, 1200);
    expect(badAmount.markedCash).toBe(1000);

    const { cleanPayout, fee } = computeLaunderedPayout(500);
    expect(cleanPayout + fee).toBe(500);
    const washed = launderMarkedCashAtDudsDave(atDave, 500);
    expect(washed.markedCash).toBe(500);
    expect(washed.patrol.cash).toBe(200 + cleanPayout);
    expect(washed.patrol.heat).toBe(0);

    const passCost = getFakePassPurchaseCost(0);
    expect(buyFakePassAtDudsDave(washed, 'clean').patrol.fakePassDurability).toBe(
      FAKE_PASS_MAX_DURABILITY,
    );

    // Mit markiertem Geld zahlen bei hohem Heat kostet mehr und löst Großrazzia aus
    const hotPassCost = getFakePassPurchaseCost(96);
    const hotAtDave = {
      ...atDave,
      markedCash: hotPassCost,
      patrol: { ...atDave.patrol, cash: 0, heat: 96 },
    };
    const raidPass = buyFakePassAtDudsDave(hotAtDave, 'marked');
    expect(raidPass.phase).toBe('minigame');
    expect(raidPass.activeMinigame?.purpose).toBe('raid');
    expect(raidPass.markedCash).toBe(0);
    expect(raidPass.patrol.fakePassDurability).toBe(FAKE_PASS_MAX_DURABILITY);

    expect(buyFakePassAtDudsDave({ ...hotAtDave, markedCash: passCost }, 'marked').phase).toBe(
      'planning',
    );
  });

  it('handles vip_dog capture, barking upkeep, feeding, ransom, and pub fencing', () => {
    const base = createGameSession(1993, { mode: 'free' });
    const parkLoc = resolveLocationById(base.grid, 'dog_park');
    expect(parkLoc).toBeDefined();
    if (!parkLoc) return;

    const atPark = { ...base, patrol: { ...base.patrol, pos: parkLoc.pos } };
    const started = startSessionOpportunity(atPark, 'vip_dog');
    expect(started.activeMinigame?.minigameId).toBe('dog_park_labyrinth');

    const captured = applySessionMinigameResult(started, {
      outcome: 'success',
      lootCash: 0,
      isMarkedCash: true,
      heatDelta: 0,
    });
    expect(captured.vipDog).not.toBeNull();

    // Zweiter Start von vip_dog im free-Modus darf vorhandenen Pudel nicht überschreiben
    const blockedRestart = startSessionOpportunity(
      { ...captured, patrol: { ...captured.patrol, pos: parkLoc.pos } },
      'vip_dog',
    );
    expect(blockedRestart.phase).toBe('planning');

    // calm_press (-4) gleicht Pudel-Gebell (+8) vor Razzia-Prüfung aus: 100 - 4(Crime) + 8 - 4 = 98 (keine Razzia)
    const calmEvent = NEWSPAPER_EVENTS.find((e) => e.id === 'calm_press');
    const quietEvent = NEWSPAPER_EVENTS.find((e) => e.id === 'quiet_city');
    expect(calmEvent && quietEvent).toBeTruthy();
    if (calmEvent && quietEvent) {
      const savedByPress = endSessionDay({
        ...captured,
        newspaper: { ...captured.newspaper, todayEvent: calmEvent },
        patrol: {
          ...captured.patrol,
          pos: DEFAULT_CITY_GRID.locations.hideout.pos,
          heat: 98,
        },
      });
      expect(savedByPress.phase).toBe('planning');
      expect(savedByPress.patrol.heat).toBe(98);

      // Nacht-Razzia behält bonusAp von quiet_city und setzt fedToday zurück
      const raidWithBonusAp = endSessionDay({
        ...captured,
        vipDog: { isPoliceChiefDog: false, fedToday: true, bonusCash: 0, eventHeatDelta: 0 },
        newspaper: { ...captured.newspaper, tomorrowEvent: quietEvent },
        patrol: {
          ...captured.patrol,
          pos: DEFAULT_CITY_GRID.locations.bank.pos,
          heat: 97,
        },
      });
      expect(raidWithBonusAp.phase).toBe('minigame');
      expect(raidWithBonusAp.patrol.apRemaining).toBe(DAILY_AP_BASE + quietEvent.bonusAp);
      expect(raidWithBonusAp.vipDog?.fedToday).toBe(false);
    }

    // Ohne Bio-Steak bellt der Pudel nachts: 20 - 4 (Crime-Tag) + 8 (Gebell) = 24
    const unfedNight = endSessionDay({
      ...captured,
      newspaper: {
        ...captured.newspaper,
        todayEvent: {
          ...captured.newspaper.todayEvent,
          extraNightlyHeatDecay: 0,
        },
      },
      patrol: {
        ...captured.patrol,
        pos: DEFAULT_CITY_GRID.locations.hideout.pos,
        heat: 20,
      },
    });
    expect(unfedNight.patrol.heat).toBe(24);
    expect(unfedNight.vipDog?.fedToday).toBe(false);

    // Mit Bio-Steak bleibt er still
    const fed = feedVipDog({ ...captured, bioSteaks: 1 });
    expect(fed.bioSteaks).toBe(0);
    expect(fed.vipDog?.fedToday).toBe(true);

    // Lösegeld im Unterschlupf zahlt markiert aus
    const ransomRes = resolveVipDogRansom({
      ...fed,
      vipDog: { isPoliceChiefDog: true, fedToday: true, bonusCash: 500, eventHeatDelta: 0 },
      patrol: { ...fed.patrol, pos: DEFAULT_CITY_GRID.locations.hideout.pos, heat: 0 },
    });
    expect(ransomRes.vipDog).toBeNull();
    expect(ransomRes.markedCash).toBe(9500);
    expect(ransomRes.patrol.heat).toBe(35);

    // Hehler im Pub zahlt sauber + Status
    const fenceRes = fenceVipDogAtPub({
      ...fed,
      vipDog: { isPoliceChiefDog: false, fedToday: true, bonusCash: 0, eventHeatDelta: 0 },
      patrol: { ...fed.patrol, pos: DEFAULT_CITY_GRID.locations.pub.pos, cash: 0, heat: 0 },
    });
    expect(fenceRes.vipDog).toBeNull();
    expect(fenceRes.patrol.cash).toBe(2800);
    expect(fenceRes.status).toBe(25);
  });

  it('supports Pub mode toggle + custom tips and Weapon Shop purchases with marked opt-in', () => {
    const base = createGameSession(1993, { startingCash: 2000 });
    const atPub = {
      ...base,
      patrol: { ...base.patrol, pos: DEFAULT_CITY_GRID.locations.pub.pos },
    };

    const tips = getAvailableCustomTips(atPub);
    expect(tips.length).toBeGreaterThan(0);
    const chosenTip = tips[0];
    if (!chosenTip) return;

    const withTip = buyCustomTipAtPub(atPub, chosenTip.id, 'clean');
    expect(withTip.board.activeOffers.some((o) => o.opportunityId === chosenTip.id)).toBe(true);
    expect(withTip.patrol.cash).toBeLessThan(2000);

    const freeBoard = toggleSessionBoardMode(withTip, 'free');
    expect(freeBoard.board.mode).toBe('free');
    expect(freeBoard.board.activeOffers.length).toBe(4);

    const atShop = {
      ...base,
      markedCash: 1000,
      patrol: {
        ...base.patrol,
        cash: 1000,
        pos: DEFAULT_CITY_GRID.locations.weapon_shop.pos,
        policeUnits: [
          {
            id: 'uc_1',
            kind: 'undercover' as const,
            pos: { x: 1, y: 2 },
            dir: 'E' as const,
            cooldownSteps: 0,
            isRevealed: false,
          },
        ],
      },
    };

    const withScanner = buyPoliceScannerAtShop(atShop, 'clean');
    expect(withScanner.patrol.hasPoliceScanner).toBe(true);
    expect(withScanner.patrol.cash).toBe(1000 - POLICE_SCANNER_COST);
    expect(withScanner.patrol.policeUnits.every((u) => u.isRevealed)).toBe(true);

    const withPouch = buyTreatPouchAtShop(withScanner, 'marked');
    expect(withPouch.ownedItemIds).toContain('treat_pouch');
    expect(withPouch.markedCash).toBe(1000 - TREAT_POUCH_COST);
    expect(withPouch.patrol.heat).toBe(computeMarkedCashSpendHeat(TREAT_POUCH_COST));

    const withSteak = buyBioSteakAtShop(withPouch, 'clean');
    expect(withSteak.bioSteaks).toBe(1);
    expect(withSteak.patrol.cash).toBe(1000 - POLICE_SCANNER_COST - BIO_STEAK_COST);
  });
});
