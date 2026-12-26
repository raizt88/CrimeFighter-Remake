import { describe, expect, it } from 'vitest';
import { DAILY_AP_BASE } from '../src/engine/balance.ts';
import {
  applySessionMinigameResult,
  createGameSession,
  endSessionDay,
  GAME_SESSION_SCHEMA_VERSION,
  startSessionOpportunity,
} from '../src/engine/gameSession.ts';
import { resolveLocationById } from '../src/engine/grid.ts';
import {
  advanceNewspaper,
  createInitialNewspaper,
  EMPTY_DAILY_REPORT,
  NEWSPAPER_EVENTS,
} from '../src/engine/newspaper.ts';
import { createRng } from '../src/engine/rng.ts';

describe('morning newspaper telegraphing', () => {
  it('generates deterministic editions and rolls tomorrow event into today', () => {
    const a = createInitialNewspaper(createRng(42));
    const b = createInitialNewspaper(createRng(42));
    expect(a).toEqual(b);
    expect(a.todayEvent.id).not.toBe(a.tomorrowEvent.id);

    const day2 = advanceNewspaper(
      a,
      2,
      { ...EMPTY_DAILY_REPORT, coupTitle: 'Nachtschicht im Bank-Tresor' },
      createRng(99),
    );
    expect(day2.day).toBe(2);
    expect(day2.todayEvent.id).toBe(a.tomorrowEvent.id);
    expect(day2.recapHeadline).toContain('Nachtschicht im Bank-Tresor');
    expect(day2.todayEvent.id).not.toBe(day2.tomorrowEvent.id);
  });

  it('applies active todayEvent mechanics (bonus AP, calm press decay, bank crackdown)', () => {
    const quietEvent = NEWSPAPER_EVENTS.find((e) => e.id === 'quiet_city');
    const calmEvent = NEWSPAPER_EVENTS.find((e) => e.id === 'calm_press');
    const bankEvent = NEWSPAPER_EVENTS.find((e) => e.id === 'bank_crackdown');
    expect(quietEvent && calmEvent && bankEvent).toBeTruthy();
    if (!quietEvent || !calmEvent || !bankEvent) return;

    const base = createGameSession(1993);
    expect(base.schemaVersion).toBe(GAME_SESSION_SCHEMA_VERSION);

    const beforeQuiet = {
      ...base,
      newspaper: { ...base.newspaper, tomorrowEvent: quietEvent },
    };
    const quietDay = endSessionDay(beforeQuiet);
    expect(quietDay.newspaper.todayEvent.id).toBe('quiet_city');
    expect(quietDay.patrol.apRemaining).toBe(DAILY_AP_BASE + quietEvent.bonusAp);

    const beforeCalm = {
      ...base,
      patrol: { ...base.patrol, heat: 30 },
      newspaper: { ...base.newspaper, todayEvent: calmEvent },
    };
    const afterCalm = endSessionDay(beforeCalm);
    // 30 - 10 (ruhiger Tag) - 4 (calm_press) = 16
    expect(afterCalm.patrol.heat).toBe(16);

    // Bank-Crackdown erhöht Heat beim Bank-Coup um +8
    const bankBoardOffer = base.board.activeOffers.find((o) =>
      o.opportunityId.startsWith('bank_'),
    );
    const riggedBankSession = {
      ...createGameSession(1993, { mode: 'free' }),
      newspaper: { ...base.newspaper, todayEvent: bankEvent },
    };
    const offerId = bankBoardOffer?.opportunityId ?? 'bank_vault';
    const bankLoc = resolveLocationById(riggedBankSession.grid, 'bank');
    expect(bankLoc).toBeDefined();
    if (!bankLoc) return;

    const atBank = {
      ...riggedBankSession,
      patrol: { ...riggedBankSession.patrol, pos: bankLoc.pos },
    };
    const started = startSessionOpportunity(atBank, offerId);
    const busted = applySessionMinigameResult(started, {
      outcome: 'busted',
      lootCash: 0,
      isMarkedCash: false,
      heatDelta: 5,
    });
    expect(busted.patrol.heat).toBe(5 + bankEvent.bankHeatDelta);
    expect(busted.dailyReport.coupBusted).toBe(true);
  });
});
