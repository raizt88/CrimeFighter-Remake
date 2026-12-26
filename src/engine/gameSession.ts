import type {
  CrewMemberStats,
  MinigameContext,
  MinigameResult,
} from '../contracts/minigame.ts';
import { OPPORTUNITY_CATALOG, isVersionUnlocked } from '../data/catalog.ts';
import {
  minigameResultSchema,
  type Opportunity,
} from '../data/opportunity.schema.ts';
import {
  applyHeatDelta,
  BIO_STEAK_COST,
  computeLaunderedPayout,
  computeMarkedCashSpendHeat,
  DAILY_AP_BASE,
  FAKE_PASS_MAX_DURABILITY,
  getFakePassPurchaseCost,
  POLICE_SCANNER_COST,
  RAID_TRIGGER_HEAT,
  TREAT_POUCH_COST,
  VIP_DOG_BARKING_HEAT,
  type TransportMode,
} from './balance.ts';
import {
  DEFAULT_CITY_GRID,
  resolveLocationById,
  samePos,
  type CityGrid,
  type GridPos,
} from './grid.ts';
import {
  advanceOpportunityDay,
  createOpportunityBoard,
  getActiveOpportunityDetails,
  getTipCost,
  markOpportunityCompleted,
  requestCustomTip,
  resolveOpportunityOutcome,
  setBoardMode,
  type ActiveOffer,
  type BoardMode,
  type OpportunityBoardState,
} from './opportunityManager.ts';
import {
  advanceNewspaper,
  createInitialNewspaper,
  EMPTY_DAILY_REPORT,
  type DailyReportLog,
  type NewspaperEdition,
} from './newspaper.ts';
import { computeRoutePreview, type RoutePreview } from './pathfinding.ts';
import {
  endDay,
  resolveCheckpoint,
  resolveRaidOutcome,
  simulateMovement,
  spawnPoliceUnits,
  triggerCrimeAlert,
  type CheckpointChoice,
  type PatrolStepState,
  type PoliceInterrupt,
} from './police.ts';
import { createRng, type SeededRng } from './rng.ts';

export const GAME_SESSION_SCHEMA_VERSION = 2;
export const DEFAULT_MAX_DAYS = 14;
export const DEFAULT_STARTING_CASH = 600;
export const DEFAULT_FAKE_PASS_DURABILITY = FAKE_PASS_MAX_DURABILITY;

export type PaymentSource = 'clean' | 'marked';

export type GamePhase =
  | 'planning'
  | 'moving'
  | 'interrupt'
  | 'minigame'
  | 'game_over';

export type GameEndReason = 'day_limit' | 'busted' | null;
export type MinigamePurpose = 'opportunity' | 'checkpoint_escape' | 'raid';

export interface ActiveMinigameSession {
  readonly minigameId: string;
  readonly purpose: MinigamePurpose;
  readonly opportunityId?: string;
  readonly choice?: CheckpointChoice;
  readonly raidAfterDayLimit?: boolean;
  readonly targetPos: GridPos;
  readonly context: MinigameContext;
}

export interface VipDogState {
  readonly isPoliceChiefDog: boolean;
  readonly fedToday: boolean;
  readonly bonusCash: number;
  readonly eventHeatDelta: number;
}

export interface GameSessionState {
  readonly schemaVersion: number;
  readonly seed: number;
  readonly rngState: number;
  readonly day: number;
  readonly maxDays: number;
  readonly phase: GamePhase;
  readonly grid: CityGrid;
  readonly patrol: PatrolStepState;
  readonly markedCash: number;
  readonly status: number;
  readonly ownedItemIds: readonly string[];
  readonly bioSteaks: number;
  readonly vipDog: VipDogState | null;
  readonly board: OpportunityBoardState;
  readonly newspaper: NewspaperEdition;
  readonly dailyReport: DailyReportLog;
  readonly committedCrimeToday: boolean;
  readonly pendingPath: readonly GridPos[];
  readonly activeInterrupt: PoliceInterrupt | null;
  readonly activeMinigame: ActiveMinigameSession | null;
  readonly lastNotice: string | null;
  readonly endReason: GameEndReason;
}

export type OfferWithOpportunity = ActiveOffer & {
  readonly opportunity: Opportunity;
};

const DEFAULT_CREW_ID = 'boss';
const DEFAULT_CREW_STATS: Readonly<Record<string, CrewMemberStats>> = {
  [DEFAULT_CREW_ID]: {
    strength: 5,
    intelligence: 6,
    brutality: 4,
  },
};

function buildBaseContext(
  patrol: PatrolStepState,
  rng: SeededRng,
  difficulty: number,
  ownedItemIds: readonly string[] = [],
  opportunityId?: string,
): MinigameContext {
  const itemIds = patrol.hasPoliceScanner
    ? [...new Set(['police_scanner', ...ownedItemIds])]
    : [...ownedItemIds];
  return {
    memberIds: [DEFAULT_CREW_ID],
    stats: DEFAULT_CREW_STATS,
    itemIds,
    perkIds: [],
    heat: patrol.heat,
    seed: rng.nextInt(1, 0x7ffffffe),
    difficulty,
    ...(opportunityId !== undefined ? { opportunityId } : {}),
  };
}

function buildPoliceChaseSession(
  patrol: PatrolStepState,
  rng: SeededRng,
  purpose: 'checkpoint_escape' | 'raid',
  targetPos: GridPos,
  options?: {
    readonly choice?: CheckpointChoice;
    readonly raidAfterDayLimit?: boolean;
  },
): ActiveMinigameSession {
  const difficulty = purpose === 'raid' ? 3 : patrol.heat >= 45 ? 2 : 1;
  return {
    minigameId: 'police_chase',
    purpose,
    targetPos,
    ...(options?.choice !== undefined ? { choice: options.choice } : {}),
    ...(options?.raidAfterDayLimit !== undefined
      ? { raidAfterDayLimit: options.raidAfterDayLimit }
      : {}),
    context: buildBaseContext(patrol, rng, difficulty),
  };
}

export function createGameSession(
  seed = 1993,
  options?: {
    readonly grid?: CityGrid;
    readonly mode?: BoardMode;
    readonly maxDays?: number;
    readonly startingCash?: number;
    readonly transport?: TransportMode;
    readonly fakePassDurability?: number;
  },
): GameSessionState {
  const rng = createRng(seed);
  const grid = options?.grid ?? DEFAULT_CITY_GRID;
  const hideoutPos = grid.locations.hideout.pos;

  const board = createOpportunityBoard(
    OPPORTUNITY_CATALOG,
    {
      mode: options?.mode ?? 'dynamic',
      activeVersion: 'v0.2',
      startDay: 1,
    },
    rng,
  );

  const newspaper = createInitialNewspaper(rng);
  const patrol: PatrolStepState = {
    pos: hideoutPos,
    apRemaining: DAILY_AP_BASE + newspaper.todayEvent.bonusAp,
    carStepBuffer: 0,
    heat: 0,
    transport: options?.transport ?? 'on_foot',
    hasPoliceScanner: false,
    fakePassDurability: options?.fakePassDurability ?? DEFAULT_FAKE_PASS_DURABILITY,
    cash: options?.startingCash ?? DEFAULT_STARTING_CASH,
    policeUnits: spawnPoliceUnits(grid, 0, rng, {
      avoidPos: hideoutPos,
    }),
    crimeAlert: null,
  };

  return {
    schemaVersion: GAME_SESSION_SCHEMA_VERSION,
    seed,
    rngState: rng.getState(),
    day: 1,
    maxDays: options?.maxDays ?? DEFAULT_MAX_DAYS,
    phase: 'planning',
    grid,
    patrol,
    markedCash: 0,
    status: 0,
    ownedItemIds: [],
    bioSteaks: 0,
    vipDog: null,
    board,
    newspaper,
    dailyReport: EMPTY_DAILY_REPORT,
    committedCrimeToday: false,
    pendingPath: [],
    activeInterrupt: null,
    activeMinigame: null,
    lastNotice: 'Ziel auf der Karte anklicken oder Tipp vom Schwarzen Brett wählen.',
    endReason: null,
  };
}

export interface PaymentResult {
  readonly ok: boolean;
  readonly patrol: PatrolStepState;
  readonly markedCash: number;
  readonly heatDelta: number;
  readonly raidTriggered: boolean;
  readonly reason?: string;
}

/**
 * Verbucht Kosten strikt nach gewählter Zahlungsquelle.
 * Markiertes Geld wird NIEMALS stillschweigend genutzt — nur per explizitem Opt-in ('marked').
 */
export function applySessionPayment(
  session: Pick<GameSessionState, 'patrol' | 'markedCash'>,
  cost: number,
  paymentSource: PaymentSource,
): PaymentResult {
  if (!Number.isInteger(cost) || cost < 0) {
    throw new RangeError(`Invalid payment cost: ${String(cost)}.`);
  }

  if (paymentSource === 'clean') {
    if (session.patrol.cash < cost) {
      return {
        ok: false,
        patrol: session.patrol,
        markedCash: session.markedCash,
        heatDelta: 0,
        raidTriggered: false,
        reason: `Zu wenig sauberes Bargeld (${cost.toLocaleString('de-DE')} € nötig).`,
      };
    }
    return {
      ok: true,
      patrol: {
        ...session.patrol,
        cash: session.patrol.cash - cost,
      },
      markedCash: session.markedCash,
      heatDelta: 0,
      raidTriggered: false,
    };
  }

  if (session.markedCash < cost) {
    return {
      ok: false,
      patrol: session.patrol,
      markedCash: session.markedCash,
      heatDelta: 0,
      raidTriggered: false,
      reason: `Zu wenig markiertes Geld (${cost.toLocaleString('de-DE')} € nötig).`,
    };
  }

  const heatDelta = computeMarkedCashSpendHeat(cost);
  const heatRes = applyHeatDelta(session.patrol.heat, heatDelta);
  return {
    ok: true,
    patrol: {
      ...session.patrol,
      heat: heatRes.heat,
    },
    markedCash: session.markedCash - cost,
    heatDelta,
    raidTriggered: heatRes.raidTriggered,
  };
}

function finalizePurchaseWithOptionalRaid(
  session: GameSessionState,
  nextPatrol: PatrolStepState,
  nextMarkedCash: number,
  raidTriggered: boolean,
  notice: string,
): GameSessionState {
  if (!raidTriggered) {
    return {
      ...session,
      patrol: nextPatrol,
      markedCash: nextMarkedCash,
      lastNotice: notice,
    };
  }

  const rng = createRng(session.rngState);
  const chaseSession = buildPoliceChaseSession(
    nextPatrol,
    rng,
    'raid',
    nextPatrol.pos,
  );
  const nextDailyReport: DailyReportLog = raidTriggered
    ? { ...session.dailyReport, raidTriggered: true }
    : session.dailyReport;
  return {
    ...session,
    rngState: rng.getState(),
    patrol: nextPatrol,
    markedCash: nextMarkedCash,
    dailyReport: nextDailyReport,
    pendingPath: [],
    phase: 'minigame',
    activeMinigame: chaseSession,
    lastNotice: `${notice} — GROSSRAZZIA! Markierte Scheine aufgeflogen!`,
  };
}

export function launderMarkedCashAtDudsDave(
  session: GameSessionState,
  amount?: number,
): GameSessionState {
  if (session.phase !== 'planning') return session;
  if (!samePos(session.patrol.pos, session.grid.locations.duds_dave.pos)) {
    return {
      ...session,
      lastNotice: 'Geldwäsche nur vor Ort bei Duds-Dave möglich.',
    };
  }
  if (session.markedCash <= 0) {
    return {
      ...session,
      lastNotice: 'Kein markiertes Geld zum Waschen vorhanden.',
    };
  }

  const targetAmount = amount ?? session.markedCash;
  if (
    !Number.isInteger(targetAmount) ||
    targetAmount <= 0 ||
    targetAmount > session.markedCash
  ) {
    return {
      ...session,
      lastNotice: 'Ungültiger Betrag für die Geldwäsche.',
    };
  }

  const { cleanPayout, fee } = computeLaunderedPayout(targetAmount);
  return {
    ...session,
    markedCash: session.markedCash - targetAmount,
    patrol: {
      ...session.patrol,
      cash: session.patrol.cash + cleanPayout,
    },
    lastNotice: `Duds-Dave wäscht ${targetAmount.toLocaleString('de-DE')} € → +${cleanPayout.toLocaleString('de-DE')} € sauber (Abschlag ${fee.toLocaleString('de-DE')} €).`,
  };
}

export function buyFakePassAtDudsDave(
  session: GameSessionState,
  paymentSource: PaymentSource = 'clean',
): GameSessionState {
  if (session.phase !== 'planning') return session;
  if (!samePos(session.patrol.pos, session.grid.locations.duds_dave.pos)) {
    return {
      ...session,
      lastNotice: 'Falsche Pässe gibt es nur vor Ort bei Duds-Dave.',
    };
  }
  if (session.patrol.fakePassDurability >= FAKE_PASS_MAX_DURABILITY) {
    return {
      ...session,
      lastNotice: `Dein falscher Pass hat noch volle ${FAKE_PASS_MAX_DURABILITY} Nutzungen.`,
    };
  }

  const cost = getFakePassPurchaseCost(session.patrol.heat);
  const payment = applySessionPayment(session, cost, paymentSource);
  if (!payment.ok) {
    return {
      ...session,
      lastNotice: payment.reason ?? 'Zahlung fehlgeschlagen.',
    };
  }

  const nextPatrol: PatrolStepState = {
    ...payment.patrol,
    fakePassDurability: FAKE_PASS_MAX_DURABILITY,
  };
  const suffix =
    paymentSource === 'marked'
      ? ` (markiert gezahlt, Heat +${payment.heatDelta})`
      : '';
  return finalizePurchaseWithOptionalRaid(
    session,
    nextPatrol,
    payment.markedCash,
    payment.raidTriggered,
    `Neuer falscher Pass (${FAKE_PASS_MAX_DURABILITY}×) für ${cost.toLocaleString('de-DE')} €${suffix}.`,
  );
}

export function resolveVipDogRansom(
  session: GameSessionState,
): GameSessionState {
  if (session.phase !== 'planning' || session.vipDog === null) return session;
  if (!samePos(session.patrol.pos, session.grid.locations.hideout.pos)) {
    return {
      ...session,
      lastNotice: 'Lösegeld-Übergabe nur aus dem Unterschlupf heraus.',
    };
  }

  const opp = OPPORTUNITY_CATALOG.find((entry) => entry.id === 'vip_dog');
  const outcome = opp?.outcomes.find((o) => o.type === 'ransom');
  if (outcome === undefined) {
    throw new Error('Missing vip_dog ransom outcome in catalog.');
  }

  const multiplier = session.vipDog.isPoliceChiefDog ? 2 : 1;
  const twistHeat = session.vipDog.isPoliceChiefDog ? 20 : 0;
  const lootCash = outcome.cash * multiplier + session.vipDog.bonusCash;
  const totalHeatDelta =
    (outcome.heat ?? 0) + twistHeat + session.vipDog.eventHeatDelta;
  const heatRes = applyHeatDelta(session.patrol.heat, totalHeatDelta);
  const nextPatrol = triggerCrimeAlert(
    { ...session.patrol, heat: heatRes.heat },
    session.grid.locations.hideout.pos,
  );
  const twistLabel = session.vipDog.isPoliceChiefDog
    ? ' · Twist: Polizeichef-Pudel (2× Lösegeld!)'
    : '';
  const notice = `Lösegeld kassiert: +${lootCash.toLocaleString('de-DE')} € markiert · Heat +${totalHeatDelta}${twistLabel}`;

  return finalizePurchaseWithOptionalRaid(
    {
      ...session,
      vipDog: null,
      committedCrimeToday: true,
      dailyReport: {
        ...session.dailyReport,
        twistFlag: session.vipDog.isPoliceChiefDog
          ? 'police_chief_dog'
          : session.dailyReport.twistFlag,
      },
    },
    nextPatrol,
    session.markedCash + lootCash,
    heatRes.raidTriggered,
    notice,
  );
}

export function fenceVipDogAtPub(
  session: GameSessionState,
): GameSessionState {
  if (session.phase !== 'planning' || session.vipDog === null) return session;
  if (!samePos(session.patrol.pos, session.grid.locations.pub.pos)) {
    return {
      ...session,
      lastNotice: 'Hehler-Übergabe des Pudels nur im Pub möglich.',
    };
  }

  const opp = OPPORTUNITY_CATALOG.find((entry) => entry.id === 'vip_dog');
  const outcome = opp?.outcomes.find((o) => o.type === 'pub_fence');
  if (outcome === undefined) {
    throw new Error('Missing vip_dog pub_fence outcome in catalog.');
  }

  const multiplier = session.vipDog.isPoliceChiefDog ? 2 : 1;
  const twistHeat = session.vipDog.isPoliceChiefDog ? 10 : 0;
  const lootCash = outcome.cash * multiplier + Math.round(session.vipDog.bonusCash * 0.5);
  const totalHeatDelta = (outcome.heat ?? 0) + twistHeat;
  const heatRes = applyHeatDelta(session.patrol.heat, totalHeatDelta);
  const nextPatrol: PatrolStepState = {
    ...session.patrol,
    cash: session.patrol.cash + lootCash,
    heat: heatRes.heat,
  };
  const statusGain = outcome.status ?? 0;
  const twistLabel = session.vipDog.isPoliceChiefDog
    ? ` · Twist: Polizeichef-Pudel (+${twistHeat} Heat)`
    : '';
  const notice = `VIP-Pudel im Pub verhöckert: +${lootCash.toLocaleString('de-DE')} € sauber · Status +${statusGain}${twistLabel}`;

  return finalizePurchaseWithOptionalRaid(
    {
      ...session,
      vipDog: null,
      status: session.status + statusGain,
      committedCrimeToday: true,
      dailyReport: {
        ...session.dailyReport,
        twistFlag: session.vipDog.isPoliceChiefDog
          ? 'police_chief_dog'
          : session.dailyReport.twistFlag,
      },
    },
    nextPatrol,
    session.markedCash,
    heatRes.raidTriggered,
    notice,
  );
}

export function feedVipDog(session: GameSessionState): GameSessionState {
  if (session.phase !== 'planning' || session.vipDog === null) return session;
  if (session.vipDog.fedToday) {
    return {
      ...session,
      lastNotice: 'Der VIP-Pudel ist heute schon satt und ruhig.',
    };
  }
  if (session.bioSteaks <= 0) {
    return {
      ...session,
      lastNotice: 'Kein Bio-Steak dabei — hol eins bei Eisen-Karl.',
    };
  }
  return {
    ...session,
    bioSteaks: session.bioSteaks - 1,
    vipDog: { ...session.vipDog, fedToday: true },
    lastNotice: 'Bio-Steak verfüttert — der Pudel schweigt bis morgen.',
  };
}

export function toggleSessionBoardMode(
  session: GameSessionState,
  mode: BoardMode,
): GameSessionState {
  if (session.phase !== 'planning') return session;
  if (!samePos(session.patrol.pos, session.grid.locations.pub.pos)) {
    return {
      ...session,
      lastNotice: 'Modus-Wechsel am Schwarzen Brett nur im Pub möglich.',
    };
  }
  if (session.board.mode === mode) return session;
  const rng = createRng(session.rngState);
  const nextBoard = setBoardMode(session.board, OPPORTUNITY_CATALOG, mode, rng);
  return {
    ...session,
    rngState: rng.getState(),
    board: nextBoard,
    lastNotice:
      mode === 'free'
        ? 'Schwarzes Brett auf „Freie Karte“ umgestellt.'
        : 'Schwarzes Brett auf „Dynamische Stadt“ umgestellt.',
  };
}

export function getAvailableCustomTips(
  session: GameSessionState,
): readonly Opportunity[] {
  const activeIds = new Set(session.board.activeOffers.map((o) => o.opportunityId));
  return OPPORTUNITY_CATALOG.filter(
    (op) =>
      isVersionUnlocked(op.minVersion, session.board.activeVersion) &&
      !activeIds.has(op.id),
  );
}

export function buyCustomTipAtPub(
  session: GameSessionState,
  opportunityId: string,
  paymentSource: PaymentSource = 'clean',
): GameSessionState {
  if (session.phase !== 'planning') return session;
  if (!samePos(session.patrol.pos, session.grid.locations.pub.pos)) {
    return {
      ...session,
      lastNotice: 'Wunsch-Tipps gibt es nur vor Ort im Pub.',
    };
  }

  const target = getAvailableCustomTips(session).find((op) => op.id === opportunityId);
  if (target === undefined) {
    return {
      ...session,
      lastNotice: 'Dieser Tipp ist bereits aktiv oder nicht verfügbar.',
    };
  }

  const cost = getTipCost(target);
  const payment = applySessionPayment(session, cost, paymentSource);
  if (!payment.ok) {
    return {
      ...session,
      lastNotice: payment.reason ?? 'Zahlung fehlgeschlagen.',
    };
  }

  const tipRes = requestCustomTip(
    session.board,
    OPPORTUNITY_CATALOG,
    target.id,
    cost,
  );
  const suffix =
    paymentSource === 'marked'
      ? ` (markiert gezahlt, Heat +${payment.heatDelta})`
      : '';
  return finalizePurchaseWithOptionalRaid(
    { ...session, board: tipRes.board },
    payment.patrol,
    payment.markedCash,
    payment.raidTriggered,
    `Wunsch-Tipp „${target.title}“ angepinnt (${cost.toLocaleString('de-DE')} €)${suffix}.`,
  );
}

export function buyPoliceScannerAtShop(
  session: GameSessionState,
  paymentSource: PaymentSource = 'clean',
): GameSessionState {
  if (session.phase !== 'planning') return session;
  if (!samePos(session.patrol.pos, session.grid.locations.weapon_shop.pos)) {
    return {
      ...session,
      lastNotice: 'Ausrüstung gibt es nur bei Eisen-Karl.',
    };
  }
  if (session.patrol.hasPoliceScanner) {
    return {
      ...session,
      lastNotice: 'Du besitzt bereits einen Polizeifunk-Scanner.',
    };
  }

  const payment = applySessionPayment(session, POLICE_SCANNER_COST, paymentSource);
  if (!payment.ok) {
    return {
      ...session,
      lastNotice: payment.reason ?? 'Zahlung fehlgeschlagen.',
    };
  }

  const nextPatrol: PatrolStepState = {
    ...payment.patrol,
    hasPoliceScanner: true,
    policeUnits: payment.patrol.policeUnits.map((unit) => ({
      ...unit,
      isRevealed: true,
    })),
  };
  const suffix =
    paymentSource === 'marked'
      ? ` (markiert gezahlt, Heat +${payment.heatDelta})`
      : '';
  return finalizePurchaseWithOptionalRaid(
    session,
    nextPatrol,
    payment.markedCash,
    payment.raidTriggered,
    `Polizeifunk-Scanner gekauft — alle Zivilstreifen enttarnt${suffix}.`,
  );
}

export function buyTreatPouchAtShop(
  session: GameSessionState,
  paymentSource: PaymentSource = 'clean',
): GameSessionState {
  if (session.phase !== 'planning') return session;
  if (!samePos(session.patrol.pos, session.grid.locations.weapon_shop.pos)) {
    return {
      ...session,
      lastNotice: 'Ausrüstung gibt es nur bei Eisen-Karl.',
    };
  }
  if (session.ownedItemIds.includes('treat_pouch')) {
    return {
      ...session,
      lastNotice: 'Leckerli-Beutel schon im Gepäck.',
    };
  }

  const payment = applySessionPayment(session, TREAT_POUCH_COST, paymentSource);
  if (!payment.ok) {
    return {
      ...session,
      lastNotice: payment.reason ?? 'Zahlung fehlgeschlagen.',
    };
  }

  const suffix =
    paymentSource === 'marked'
      ? ` (markiert gezahlt, Heat +${payment.heatDelta})`
      : '';
  return finalizePurchaseWithOptionalRaid(
    {
      ...session,
      ownedItemIds: [...session.ownedItemIds, 'treat_pouch'],
    },
    payment.patrol,
    payment.markedCash,
    payment.raidTriggered,
    `Leckerli-Beutel gekauft (+2 Leckerli im Hundepark)${suffix}.`,
  );
}

export function buyBioSteakAtShop(
  session: GameSessionState,
  paymentSource: PaymentSource = 'clean',
): GameSessionState {
  if (session.phase !== 'planning') return session;
  if (!samePos(session.patrol.pos, session.grid.locations.weapon_shop.pos)) {
    return {
      ...session,
      lastNotice: 'Bio-Steaks gibt es bei Eisen-Karl.',
    };
  }

  const payment = applySessionPayment(session, BIO_STEAK_COST, paymentSource);
  if (!payment.ok) {
    return {
      ...session,
      lastNotice: payment.reason ?? 'Zahlung fehlgeschlagen.',
    };
  }

  const suffix =
    paymentSource === 'marked'
      ? ` (markiert gezahlt, Heat +${payment.heatDelta})`
      : '';
  return finalizePurchaseWithOptionalRaid(
    { ...session, bioSteaks: session.bioSteaks + 1 },
    payment.patrol,
    payment.markedCash,
    payment.raidTriggered,
    `Bio-Steak gekauft (${session.bioSteaks + 1}× auf Lager)${suffix}.`,
  );
}

export function getActiveOffers(
  session: GameSessionState,
): readonly OfferWithOpportunity[] {
  return getActiveOpportunityDetails(session.board, OPPORTUNITY_CATALOG);
}

export function getOffersAtPos(
  session: GameSessionState,
  pos: GridPos,
): readonly OfferWithOpportunity[] {
  return getActiveOffers(session).filter((offer) => {
    const loc = resolveLocationById(session.grid, offer.opportunity.location);
    return loc !== undefined && samePos(loc.pos, pos);
  });
}

export function previewSessionRoute(
  session: GameSessionState,
  target: GridPos,
  avoidVisibleDanger = true,
): RoutePreview {
  return computeRoutePreview(session.grid, session.patrol.pos, target, {
    transport: session.patrol.transport,
    policeUnits: session.patrol.policeUnits,
    heat: session.patrol.heat,
    avoidVisibleDanger,
  });
}

export function startSessionRoute(
  session: GameSessionState,
  target: GridPos,
  avoidVisibleDanger = true,
): GameSessionState {
  if (session.phase !== 'planning' && session.phase !== 'moving') {
    return session;
  }

  if (samePos(session.patrol.pos, target)) {
    return {
      ...session,
      phase: 'planning',
      pendingPath: [],
    };
  }

  const preview = previewSessionRoute(session, target, avoidVisibleDanger);
  if (!preview.reachable) {
    return {
      ...session,
      lastNotice: 'Ziel nicht erreichbar (Häuserblock oder für Transport gesperrt).',
    };
  }

  if (preview.apCost > session.patrol.apRemaining) {
    return {
      ...session,
      lastNotice: `Nicht genug AP (${preview.apCost} benötigt, ${session.patrol.apRemaining} übrig).`,
    };
  }

  return {
    ...session,
    phase: 'moving',
    pendingPath: preview.path,
    lastNotice:
      preview.dangerTileCount > 0
        ? `Route gestartet (${preview.apCost} AP, ${preview.dangerTileCount} Gefahrenfeld(er)).`
        : `Route gestartet (${preview.apCost} AP, unauffällig).`,
  };
}

export function cancelSessionRoute(session: GameSessionState): GameSessionState {
  if (session.phase !== 'moving') return session;
  return {
    ...session,
    phase: 'planning',
    pendingPath: [],
    lastNotice: 'Bewegung gestoppt.',
  };
}

export function advanceSessionMovementStep(
  session: GameSessionState,
): GameSessionState {
  if (session.phase !== 'moving') return session;

  const nextPos = session.pendingPath[0];
  if (nextPos === undefined) {
    return {
      ...session,
      phase: 'planning',
      pendingPath: [],
    };
  }

  const rng = createRng(session.rngState);
  const stepRes = simulateMovement(session.grid, session.patrol, [nextPos], rng);
  const remaining = session.pendingPath.slice(stepRes.traversedPath.length);

  if (stepRes.status === 'interrupted' && stepRes.interrupt !== undefined) {
    return {
      ...session,
      rngState: rng.getState(),
      patrol: stepRes.state,
      pendingPath: remaining,
      phase: 'interrupt',
      activeInterrupt: stepRes.interrupt,
      lastNotice:
        stepRes.interrupt.reason === 'intercept'
          ? 'Polizeikontrolle! Direkt abgefangen.'
          : 'Polizeikontrolle! Im Sichtkegel entdeckt.',
    };
  }

  if (stepRes.status === 'out_of_ap') {
    return {
      ...session,
      rngState: rng.getState(),
      patrol: stepRes.state,
      pendingPath: [],
      phase: 'planning',
      lastNotice: 'AP aufgebraucht. Tag beenden für Nacht-Rückzug (+5 Heat).',
    };
  }

  if (stepRes.status === 'blocked') {
    return {
      ...session,
      rngState: rng.getState(),
      patrol: stepRes.state,
      pendingPath: [],
      phase: 'planning',
      lastNotice: 'Weg blockiert — Route abgebrochen.',
    };
  }

  if (remaining.length === 0) {
    const offersHere = getOffersAtPos(
      { ...session, patrol: stepRes.state },
      stepRes.state.pos,
    );
    const firstOffer = offersHere[0];
    const arrivalNotice =
      firstOffer !== undefined
        ? `Angekommen: ${firstOffer.opportunity.title} bereit zum Einsatz.`
        : samePos(stepRes.state.pos, session.grid.locations.hideout.pos)
          ? 'Zurück im Unterschlupf. Hier kannst du den Tag ruhig beenden.'
          : 'Ziel erreicht.';

    return {
      ...session,
      rngState: rng.getState(),
      patrol: stepRes.state,
      pendingPath: [],
      phase: 'planning',
      lastNotice: arrivalNotice,
    };
  }

  return {
    ...session,
    rngState: rng.getState(),
    patrol: stepRes.state,
    pendingPath: remaining,
    phase: 'moving',
  };
}

export function resolveSessionCheckpoint(
  session: GameSessionState,
  choice: CheckpointChoice,
): GameSessionState {
  if (session.phase !== 'interrupt' || session.activeInterrupt === null) {
    return session;
  }

  const interrupt = session.activeInterrupt;
  const optionInfo = interrupt.options.find((opt) => opt.choice === choice);
  if (optionInfo === undefined || !optionInfo.enabled) {
    return {
      ...session,
      lastNotice: optionInfo?.reason ?? 'Option derzeit nicht verfügbar.',
    };
  }

  const rng = createRng(session.rngState);
  const res = resolveCheckpoint(session.patrol, interrupt, choice, rng);

  if (res.outcome === 'cleared') {
    const resumeMoving = session.pendingPath.length > 0;
    const notice =
      choice === 'fake_pass'
        ? `Falscher Pass akzeptiert (${res.state.fakePassDurability} Nutzungen übrig).`
        : `Streife bestochen (-${optionInfo.bribeCost ?? 0} €).`;

    return {
      ...session,
      rngState: rng.getState(),
      patrol: res.state,
      activeInterrupt: null,
      phase: resumeMoving ? 'moving' : 'planning',
      lastNotice: notice,
    };
  }

  // Bei fehlgeschlagenem fake_pass hat resolveCheckpoint bereits +5 Heat addiert; Flucht addiert +5 direkt hier.
  const fleeHeatRes =
    choice === 'flee'
      ? applyHeatDelta(res.state.heat, 5)
      : { heat: res.state.heat, raidTriggered: false };
  const escalatesToRaid = res.raidTriggered || fleeHeatRes.raidTriggered;
  const purpose: 'raid' | 'checkpoint_escape' = escalatesToRaid
    ? 'raid'
    : 'checkpoint_escape';
  const nextPatrol = {
    ...res.state,
    heat: escalatesToRaid ? RAID_TRIGGER_HEAT : fleeHeatRes.heat,
  };

  const chaseSession = buildPoliceChaseSession(
    nextPatrol,
    rng,
    purpose,
    session.patrol.pos,
    { choice },
  );

  const notice =
    purpose === 'raid'
      ? 'GROSSRAZZIA! Heat 100 — entkomme zur Fluchttür!'
      : choice === 'fake_pass'
        ? 'Pass aufgeflogen (+5 Heat)! Raus durch die Gassen zur Fluchttür!'
        : 'Flucht gestartet! Erreiche die grüne Fluchttür!';

  return {
    ...session,
    rngState: rng.getState(),
    patrol: nextPatrol,
    pendingPath: [],
    activeInterrupt: null,
    phase: 'minigame',
    activeMinigame: chaseSession,
    lastNotice: notice,
  };
}

export function startSessionOpportunity(
  session: GameSessionState,
  opportunityId: string,
): GameSessionState {
  if (session.phase !== 'planning') return session;

  const offer = getActiveOffers(session).find(
    (entry) => entry.opportunityId === opportunityId,
  );
  if (offer === undefined) {
    return {
      ...session,
      lastNotice: 'Dieser Tipp ist auf dem Schwarzen Brett nicht mehr aktiv.',
    };
  }

  if (offer.opportunity.id === 'vip_dog' && session.vipDog !== null) {
    return {
      ...session,
      lastNotice:
        'Du hast schon einen VIP-Pudel — erst Lösegeld fordern oder im Pub verhökern.',
    };
  }

  const targetLoc = resolveLocationById(session.grid, offer.opportunity.location);
  if (targetLoc === undefined || !samePos(session.patrol.pos, targetLoc.pos)) {
    return {
      ...session,
      lastNotice: `Du musst zuerst zu „${targetLoc?.name ?? offer.opportunity.location}“ laufen.`,
    };
  }

  const rng = createRng(session.rngState);
  const context = buildBaseContext(
    session.patrol,
    rng,
    offer.opportunity.tier ?? 1,
    session.ownedItemIds,
    offer.opportunityId,
  );

  return {
    ...session,
    rngState: rng.getState(),
    phase: 'minigame',
    pendingPath: [],
    activeMinigame: {
      minigameId: offer.opportunity.minigameId,
      purpose: 'opportunity',
      opportunityId: offer.opportunityId,
      targetPos: targetLoc.pos,
      context,
    },
    lastNotice: `Einsatz läuft: ${offer.opportunity.title}.`,
  };
}

export function applySessionMinigameResult(
  session: GameSessionState,
  rawResult: MinigameResult,
): GameSessionState {
  if (session.phase !== 'minigame' || session.activeMinigame === null) {
    return session;
  }

  const result = minigameResultSchema.parse(rawResult);
  const active = session.activeMinigame;
  const rng = createRng(session.rngState);

  if (active.purpose === 'raid') {
    const escapedRaid = result.outcome === 'escaped' || result.outcome === 'success';
    const afterRaid = resolveRaidOutcome(
      session.grid,
      session.patrol,
      escapedRaid,
      rng,
    );

    if (!escapedRaid) {
      return {
        ...session,
        rngState: rng.getState(),
        patrol: afterRaid,
        activeMinigame: null,
        phase: 'game_over',
        endReason: 'busted',
        lastNotice: 'Razzia! In der Verfolgungsjagd gestellt — Run beendet.',
      };
    }

    const finishedLimit = active.raidAfterDayLimit === true;
    return {
      ...session,
      rngState: rng.getState(),
      patrol: afterRaid,
      activeMinigame: null,
      phase: finishedLimit ? 'game_over' : 'planning',
      endReason: finishedLimit ? 'day_limit' : null,
      lastNotice: finishedLimit
        ? 'Razzia überstanden & Tag 14 abgeschlossen — Endbilanz steht.'
        : 'Razzia entkommen! Zurück im Unterschlupf (Heat 65).',
    };
  }

  if (active.purpose === 'checkpoint_escape') {
    if (result.outcome !== 'escaped' && result.outcome !== 'success') {
      const heatRes = applyHeatDelta(session.patrol.heat, result.heatDelta);
      return {
        ...session,
        rngState: rng.getState(),
        patrol: { ...session.patrol, heat: heatRes.heat },
        activeMinigame: null,
        phase: 'game_over',
        endReason: 'busted',
        lastNotice: 'In der Polizeiflucht gestellt — Festgenommen!',
      };
    }

    // +5 Heat wurde bereits in resolveSessionCheckpoint angewendet (bei flee oder failed fake_pass).
    const heatRes = applyHeatDelta(session.patrol.heat, result.heatDelta);
    return {
      ...session,
      rngState: rng.getState(),
      patrol: { ...session.patrol, heat: heatRes.heat },
      activeMinigame: null,
      phase: 'planning',
      lastNotice:
        active.choice === 'flee'
          ? 'Entkommen! (+5 Heat). Streifen haben dich verloren.'
          : 'Trotz aufgeflogenem Pass entkommen! Streifen haben dich verloren.',
    };
  }

  // Opportunity-Minispiel (z. B. safe_crack)
  const offer =
    active.opportunityId !== undefined
      ? getActiveOffers(session).find(
          (entry) => entry.opportunityId === active.opportunityId,
        )
      : undefined;

  let nextPatrol = session.patrol;
  let nextMarkedCash = session.markedCash;
  let nextStatus = session.status;
  let nextBoard = session.board;
  let nextDailyReport = session.dailyReport;
  let committedCrimeToday = session.committedCrimeToday;
  let raidTriggered: boolean;
  let notice: string;
  const eventBankHeat =
    offer?.opportunity.location === 'bank'
      ? session.newspaper.todayEvent.bankHeatDelta
      : 0;

  if (result.outcome === 'escaped') {
    const heatRes = applyHeatDelta(nextPatrol.heat, result.heatDelta);
    nextPatrol = { ...nextPatrol, heat: heatRes.heat };
    raidTriggered = heatRes.raidTriggered;
    notice = `Einsatz abgebrochen (Heat ${result.heatDelta >= 0 ? `+${result.heatDelta}` : result.heatDelta}).`;
  } else if (result.outcome === 'busted') {
    committedCrimeToday = true;
    const totalBustedHeat = result.heatDelta + eventBankHeat;
    const heatRes = applyHeatDelta(nextPatrol.heat, totalBustedHeat);
    nextPatrol = triggerCrimeAlert(
      { ...nextPatrol, heat: heatRes.heat },
      active.targetPos,
    );
    raidTriggered = heatRes.raidTriggered;
    nextDailyReport = {
      ...nextDailyReport,
      coupTitle: offer?.opportunity.title ?? nextDailyReport.coupTitle,
      coupBusted: true,
      raidTriggered: nextDailyReport.raidTriggered || raidTriggered,
    };
    notice = `Alarm ausgelöst! Keine Beute (Heat +${totalBustedHeat}). Streifen rücken an!`;
  } else if (offer !== undefined && offer.opportunity.id === 'vip_dog') {
    committedCrimeToday = true;
    const opp = offer.opportunity;
    const isPoliceChiefDog =
      opp.twist !== undefined && rng.next() < opp.twist.chance;
    const captureHeat = session.newspaper.todayEvent.dogParkHeatDelta;
    const heatRes = applyHeatDelta(nextPatrol.heat, captureHeat);
    nextPatrol = triggerCrimeAlert(
      { ...nextPatrol, heat: heatRes.heat },
      active.targetPos,
    );
    nextBoard = markOpportunityCompleted(
      nextBoard,
      OPPORTUNITY_CATALOG,
      offer.opportunityId,
      rng,
    );
    raidTriggered = heatRes.raidTriggered;
    nextDailyReport = {
      ...nextDailyReport,
      coupTitle: opp.title,
      coupBusted: false,
      raidTriggered: nextDailyReport.raidTriggered || raidTriggered,
      twistFlag: isPoliceChiefDog ? 'police_chief_dog' : nextDailyReport.twistFlag,
    };

    const nextVipDog: VipDogState = {
      isPoliceChiefDog,
      fedToday: false,
      bonusCash: session.newspaper.todayEvent.dogParkBonusCash,
      eventHeatDelta: 0,
    };
    const twistNote = isPoliceChiefDog
      ? ' ACHTUNG: Halsband vom Polizeichef!'
      : '';
    notice = `VIP-Pudel geschnappt! Im Unterschlupf Lösegeld fordern oder im Pub verhökern (ohne Bio-Steak +${VIP_DOG_BARKING_HEAT} Heat/Nacht).${twistNote}`;

    if (raidTriggered) {
      const chaseSession = buildPoliceChaseSession(
        nextPatrol,
        rng,
        'raid',
        active.targetPos,
      );
      return {
        ...session,
        rngState: rng.getState(),
        patrol: nextPatrol,
        markedCash: nextMarkedCash,
        status: nextStatus,
        board: nextBoard,
        vipDog: nextVipDog,
        dailyReport: { ...nextDailyReport, raidTriggered: true },
        committedCrimeToday,
        activeMinigame: chaseSession,
        phase: 'minigame',
        lastNotice: `${notice} — GROSSRAZZIA! Entkomme zur Fluchttür!`,
      };
    }

    return {
      ...session,
      rngState: rng.getState(),
      patrol: nextPatrol,
      markedCash: nextMarkedCash,
      status: nextStatus,
      board: nextBoard,
      vipDog: nextVipDog,
      dailyReport: nextDailyReport,
      committedCrimeToday,
      activeMinigame: null,
      phase: 'planning',
      lastNotice: notice,
    };
  } else if (offer !== undefined) {
    committedCrimeToday = true;
    const opp = offer.opportunity;
    const chosenOutcome =
      result.outcome === 'success'
        ? opp.outcomes[0]
        : (opp.outcomes[1] ?? opp.outcomes[0]);

    if (chosenOutcome === undefined) {
      throw new Error(`Opportunity "${opp.id}" defines no outcomes.`);
    }

    const resolved = resolveOpportunityOutcome(opp, chosenOutcome.type, rng);
    const totalHeatDelta = resolved.heatDelta + result.heatDelta + eventBankHeat;
    const heatRes = applyHeatDelta(nextPatrol.heat, totalHeatDelta);

    if (resolved.isMarkedCash) {
      nextMarkedCash += resolved.lootCash;
    } else {
      nextPatrol = {
        ...nextPatrol,
        cash: nextPatrol.cash + resolved.lootCash,
      };
    }

    nextStatus += resolved.statusDelta + (result.statusDelta ?? 0);
    nextPatrol = triggerCrimeAlert(
      { ...nextPatrol, heat: heatRes.heat },
      active.targetPos,
    );
    nextBoard = markOpportunityCompleted(
      nextBoard,
      OPPORTUNITY_CATALOG,
      offer.opportunityId,
      rng,
    );
    raidTriggered = heatRes.raidTriggered;
    nextDailyReport = {
      ...nextDailyReport,
      coupTitle: opp.title,
      coupBusted: false,
      raidTriggered: nextDailyReport.raidTriggered || raidTriggered,
      twistFlag: resolved.triggeredFlags[0] ?? nextDailyReport.twistFlag,
    };

    const twistLabel =
      resolved.triggeredFlags.length > 0
        ? ` · Twist: ${resolved.triggeredFlags.join(', ')}`
        : '';
    const cashLabel = resolved.isMarkedCash
      ? `${resolved.lootCash.toLocaleString('de-DE')} € markiert`
      : `${resolved.lootCash.toLocaleString('de-DE')} €`;
    const prefix =
      result.outcome === 'success' ? 'Tresor geknackt' : 'Teilbeute gesichert';
    notice = `${prefix}: +${cashLabel} · Heat +${totalHeatDelta}${twistLabel}`;
  } else {
    committedCrimeToday = true;
    const heatRes = applyHeatDelta(nextPatrol.heat, result.heatDelta);
    if (result.isMarkedCash) {
      nextMarkedCash += result.lootCash;
    } else {
      nextPatrol = {
        ...nextPatrol,
        cash: nextPatrol.cash + result.lootCash,
      };
    }
    nextStatus += result.statusDelta ?? 0;
    nextPatrol = { ...nextPatrol, heat: heatRes.heat };
    raidTriggered = heatRes.raidTriggered;
    notice = `Einsatz beendet (+${result.lootCash} €).`;
  }

  if (raidTriggered) {
    const chaseSession = buildPoliceChaseSession(
      nextPatrol,
      rng,
      'raid',
      active.targetPos,
    );
    return {
      ...session,
      rngState: rng.getState(),
      patrol: nextPatrol,
      markedCash: nextMarkedCash,
      status: nextStatus,
      board: nextBoard,
      dailyReport: { ...nextDailyReport, raidTriggered: true },
      committedCrimeToday,
      activeMinigame: chaseSession,
      phase: 'minigame',
      lastNotice: `${notice} — GROSSRAZZIA! Entkomme zur Fluchttür!`,
    };
  }

  return {
    ...session,
    rngState: rng.getState(),
    patrol: nextPatrol,
    markedCash: nextMarkedCash,
    status: nextStatus,
    board: nextBoard,
    dailyReport: nextDailyReport,
    committedCrimeToday,
    activeMinigame: null,
    phase: 'planning',
    lastNotice: notice,
  };
}

export function endSessionDay(session: GameSessionState): GameSessionState {
  if (session.phase !== 'planning' && session.phase !== 'moving') {
    return session;
  }

  const rng = createRng(session.rngState);
  const transition = endDay(
    session.grid,
    session.patrol,
    session.day,
    session.committedCrimeToday,
    rng,
  );

  const nextVipDog: VipDogState | null =
    session.vipDog !== null ? { ...session.vipDog, fedToday: false } : null;

  if (transition.raidTriggered) {
    const reachedLimit = transition.nextDay > session.maxDays;
    const nextBoard = reachedLimit
      ? session.board
      : advanceOpportunityDay(
          session.board,
          OPPORTUNITY_CATALOG,
          transition.nextDay,
          rng,
        );
    const nextNewspaper = reachedLimit
      ? session.newspaper
      : advanceNewspaper(
          session.newspaper,
          transition.nextDay,
          {
            ...session.dailyReport,
            raidTriggered: true,
            retreatedToHideout: transition.retreatedToHideout,
          },
          rng,
        );
    const raidPatrol: PatrolStepState = {
      ...transition.state,
      apRemaining:
        DAILY_AP_BASE + (reachedLimit ? 0 : nextNewspaper.todayEvent.bonusAp),
    };
    const chaseSession = buildPoliceChaseSession(
      raidPatrol,
      rng,
      'raid',
      raidPatrol.pos,
      { raidAfterDayLimit: reachedLimit },
    );

    return {
      ...session,
      rngState: rng.getState(),
      day: reachedLimit ? session.maxDays : transition.nextDay,
      patrol: raidPatrol,
      vipDog: nextVipDog,
      board: nextBoard,
      newspaper: nextNewspaper,
      dailyReport: EMPTY_DAILY_REPORT,
      pendingPath: [],
      committedCrimeToday: false,
      phase: 'minigame',
      activeMinigame: chaseSession,
      lastNotice: 'Nächtliche GROSSRAZZIA! Rette dich durch die Hinterhöfe!',
    };
  }

  if (transition.nextDay > session.maxDays) {
    return {
      ...session,
      rngState: rng.getState(),
      day: session.maxDays,
      patrol: transition.state,
      vipDog: nextVipDog,
      dailyReport: EMPTY_DAILY_REPORT,
      pendingPath: [],
      committedCrimeToday: false,
      phase: 'game_over',
      endReason: 'day_limit',
      lastNotice: `Tag ${session.maxDays} abgeschlossen — Endbilanz steht.`,
    };
  }

  const barkingPenalty = session.vipDog !== null && !session.vipDog.fedToday;
  const barkingHeat = barkingPenalty ? VIP_DOG_BARKING_HEAT : 0;
  const extraDecay = session.newspaper.todayEvent.extraNightlyHeatDecay;
  const afterNightModifiers = applyHeatDelta(
    transition.state.heat,
    barkingHeat - extraDecay,
  );
  if (afterNightModifiers.raidTriggered) {
    const nextBoard = advanceOpportunityDay(
      session.board,
      OPPORTUNITY_CATALOG,
      transition.nextDay,
      rng,
    );
    const nextNewspaper = advanceNewspaper(
      session.newspaper,
      transition.nextDay,
      {
        ...session.dailyReport,
        raidTriggered: true,
        barkingPenaltyApplied: true,
        retreatedToHideout: transition.retreatedToHideout,
      },
      rng,
    );
    const raidPatrol: PatrolStepState = {
      ...transition.state,
      heat: RAID_TRIGGER_HEAT,
      apRemaining: DAILY_AP_BASE + nextNewspaper.todayEvent.bonusAp,
    };
    const chaseSession = buildPoliceChaseSession(
      raidPatrol,
      rng,
      'raid',
      raidPatrol.pos,
    );

    return {
      ...session,
      rngState: rng.getState(),
      day: transition.nextDay,
      patrol: raidPatrol,
      vipDog: nextVipDog,
      board: nextBoard,
      newspaper: nextNewspaper,
      dailyReport: EMPTY_DAILY_REPORT,
      pendingPath: [],
      committedCrimeToday: false,
      phase: 'minigame',
      activeMinigame: chaseSession,
      lastNotice: 'Pudel-Gebell verrät den Unterschlupf — GROSSRAZZIA!',
    };
  }

  const adjustedHeat = afterNightModifiers.heat;

  const nextNewspaper = advanceNewspaper(
    session.newspaper,
    transition.nextDay,
    {
      ...session.dailyReport,
      barkingPenaltyApplied: barkingPenalty,
      retreatedToHideout: transition.retreatedToHideout,
    },
    rng,
  );
  const nextPatrol: PatrolStepState = {
    ...transition.state,
    heat: adjustedHeat,
    apRemaining: DAILY_AP_BASE + nextNewspaper.todayEvent.bonusAp,
  };

  const nextBoard = advanceOpportunityDay(
    session.board,
    OPPORTUNITY_CATALOG,
    transition.nextDay,
    rng,
  );
  const heatDelta = nextPatrol.heat - session.patrol.heat;
  const heatText = heatDelta <= 0 ? `${heatDelta}` : `+${heatDelta}`;
  const barkNote = barkingPenalty
    ? ` · Pudel bellte (+${VIP_DOG_BARKING_HEAT} Heat)`
    : '';

  return {
    ...session,
    rngState: rng.getState(),
    day: transition.nextDay,
    patrol: nextPatrol,
    vipDog: nextVipDog,
    board: nextBoard,
    newspaper: nextNewspaper,
    dailyReport: EMPTY_DAILY_REPORT,
    pendingPath: [],
    committedCrimeToday: false,
    phase: 'planning',
    lastNotice: transition.retreatedToHideout
      ? `Nacht-Rückzug in den Unterschlupf · Tag ${transition.nextDay} (Heat ${heatText})${barkNote}.`
      : `Ruhige Nacht im Unterschlupf · Tag ${transition.nextDay} (Heat ${heatText})${barkNote}.`,
  };
}
