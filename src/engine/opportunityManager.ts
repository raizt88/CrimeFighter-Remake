import { isVersionUnlocked } from '../data/catalog.ts';
import type { GameVersion, Opportunity } from '../data/opportunity.schema.ts';
import type { SeededRng } from './rng.ts';

export type BoardMode = 'dynamic' | 'free';

export const DYNAMIC_SLOTS_MAX = 2;
export const ROTATION_INTERVAL_DAYS = 2;
export const DEFAULT_CUSTOM_TIP_COST = 350;

export interface ActiveOffer {
  readonly opportunityId: string;
  readonly addedOnDay: number;
  readonly expiresOnDay: number;
  readonly isCustomTip: boolean;
}

export interface OpportunityBoardState {
  readonly mode: BoardMode;
  readonly activeVersion: GameVersion;
  readonly currentDay: number;
  readonly nextRotationDay: number;
  readonly activeOffers: readonly ActiveOffer[];
  readonly completedIds: readonly string[];
}

export interface ResolvedOutcome {
  readonly opportunityId: string;
  readonly outcomeType: string;
  readonly lootCash: number;
  readonly isMarkedCash: boolean;
  readonly heatDelta: number;
  readonly statusDelta: number;
  readonly triggeredFlags: readonly string[];
}

function getEligibleOpportunities(
  catalog: readonly Opportunity[],
  activeVersion: GameVersion,
): Opportunity[] {
  return catalog.filter((op) => isVersionUnlocked(op.minVersion, activeVersion));
}

function pickOffersForDynamicBoard(
  eligible: readonly Opportunity[],
  day: number,
  count: number,
  excludeIds: ReadonlySet<string>,
  rng: SeededRng,
): ActiveOffer[] {
  if (eligible.length === 0 || count <= 0) return [];

  const preferred = eligible.filter((op) => !excludeIds.has(op.id));
  const pool = [...(preferred.length >= count ? preferred : eligible)];

  // Deterministischer Shuffle per SeededRng
  for (let i = pool.length - 1; i > 0; i -= 1) {
    const j = rng.nextInt(0, i);
    const a = pool[i];
    const b = pool[j];
    if (a !== undefined && b !== undefined) {
      pool[i] = b;
      pool[j] = a;
    }
  }

  const offers: ActiveOffer[] = [];
  for (const op of pool) {
    if (offers.length >= count) break;
    if (offers.some((existing) => existing.opportunityId === op.id)) continue;
    offers.push({
      opportunityId: op.id,
      addedOnDay: day,
      expiresOnDay: day + op.durationDays - 1,
      isCustomTip: false,
    });
  }

  return offers;
}

export function createOpportunityBoard(
  catalog: readonly Opportunity[],
  options: {
    readonly mode?: BoardMode;
    readonly activeVersion?: GameVersion;
    readonly startDay?: number;
  },
  rng: SeededRng,
): OpportunityBoardState {
  const mode = options.mode ?? 'dynamic';
  const activeVersion = options.activeVersion ?? 'v0.1';
  const startDay = options.startDay ?? 1;
  const eligible = getEligibleOpportunities(catalog, activeVersion);

  const activeOffers =
    mode === 'free'
      ? eligible.map((op) => ({
          opportunityId: op.id,
          addedOnDay: startDay,
          expiresOnDay: startDay + 999,
          isCustomTip: false,
        }))
      : pickOffersForDynamicBoard(
          eligible,
          startDay,
          DYNAMIC_SLOTS_MAX,
          new Set(),
          rng,
        );

  return {
    mode,
    activeVersion,
    currentDay: startDay,
    nextRotationDay: startDay + ROTATION_INTERVAL_DAYS,
    activeOffers,
    completedIds: [],
  };
}

export function advanceOpportunityDay(
  board: OpportunityBoardState,
  catalog: readonly Opportunity[],
  newDay: number,
  rng: SeededRng,
): OpportunityBoardState {
  if (newDay <= board.currentDay) {
    throw new RangeError(
      `newDay (${newDay}) must be greater than currentDay (${board.currentDay}).`,
    );
  }

  const eligible = getEligibleOpportunities(catalog, board.activeVersion);
  if (board.mode === 'free') {
    return {
      ...board,
      currentDay: newDay,
      activeOffers: eligible.map((op) => ({
        opportunityId: op.id,
        addedOnDay: board.currentDay,
        expiresOnDay: newDay + 999,
        isCustomTip: false,
      })),
    };
  }

  let kept = board.activeOffers.filter((offer) => offer.expiresOnDay >= newDay);
  let nextRotationDay = board.nextRotationDay;

  if (newDay >= board.nextRotationDay) {
    // Behalte aktive Wunsch-Tipps, rotiere reguläre Slots frisch ein
    kept = kept.filter((offer) => offer.isCustomTip);
    nextRotationDay = newDay + ROTATION_INTERVAL_DAYS;
  }

  const needed = Math.max(0, DYNAMIC_SLOTS_MAX - kept.length);
  const exclude = new Set<string>([
    ...kept.map((o) => o.opportunityId),
    ...board.activeOffers.map((o) => o.opportunityId),
  ]);
  const added = pickOffersForDynamicBoard(eligible, newDay, needed, exclude, rng);

  return {
    ...board,
    currentDay: newDay,
    nextRotationDay,
    activeOffers: [...kept, ...added],
  };
}

export function setBoardMode(
  board: OpportunityBoardState,
  catalog: readonly Opportunity[],
  mode: BoardMode,
  rng: SeededRng,
): OpportunityBoardState {
  if (board.mode === mode) return board;

  const eligible = getEligibleOpportunities(catalog, board.activeVersion);
  if (mode === 'free') {
    return {
      ...board,
      mode,
      activeOffers: eligible.map((op) => ({
        opportunityId: op.id,
        addedOnDay: board.currentDay,
        expiresOnDay: board.currentDay + 999,
        isCustomTip: false,
      })),
    };
  }

  const fresh = pickOffersForDynamicBoard(
    eligible,
    board.currentDay,
    DYNAMIC_SLOTS_MAX,
    new Set(),
    rng,
  );

  return {
    ...board,
    mode,
    nextRotationDay: board.currentDay + ROTATION_INTERVAL_DAYS,
    activeOffers: fresh,
  };
}

export function getTipCost(opportunity: Opportunity): number {
  return opportunity.unlockCost ?? DEFAULT_CUSTOM_TIP_COST;
}

export function requestCustomTip(
  board: OpportunityBoardState,
  catalog: readonly Opportunity[],
  opportunityId: string,
  playerCash: number,
): {
  readonly board: OpportunityBoardState;
  readonly remainingCash: number;
  readonly costPaid: number;
} {
  const eligible = getEligibleOpportunities(catalog, board.activeVersion);
  const target = eligible.find((op) => op.id === opportunityId);
  if (target === undefined) {
    throw new Error(`Opportunity "${opportunityId}" is not available for ${board.activeVersion}.`);
  }

  if (board.activeOffers.some((o) => o.opportunityId === opportunityId)) {
    throw new Error(`Opportunity "${opportunityId}" is already active on the board.`);
  }

  const cost = getTipCost(target);
  if (playerCash < cost) {
    throw new Error(`Not enough cash (${playerCash}) for tip cost (${cost}).`);
  }

  const customOffer: ActiveOffer = {
    opportunityId: target.id,
    addedOnDay: board.currentDay,
    expiresOnDay: board.currentDay + target.durationDays - 1,
    isCustomTip: true,
  };

  // Im dynamischen Modus verdrängt ein Wunsch-Tipp ggf. den ältesten Nicht-Wunsch-Tipp
  let nextOffers = [...board.activeOffers];
  if (board.mode === 'dynamic' && nextOffers.length >= DYNAMIC_SLOTS_MAX) {
    const replaceIndex = nextOffers.findIndex((o) => !o.isCustomTip);
    const dropIndex = replaceIndex >= 0 ? replaceIndex : 0;
    nextOffers = nextOffers.filter((_, idx) => idx !== dropIndex);
  }
  nextOffers.push(customOffer);

  return {
    board: {
      ...board,
      activeOffers: nextOffers,
    },
    remainingCash: playerCash - cost,
    costPaid: cost,
  };
}

export function markOpportunityCompleted(
  board: OpportunityBoardState,
  catalog: readonly Opportunity[],
  opportunityId: string,
  rng: SeededRng,
): OpportunityBoardState {
  const completedIds = board.completedIds.includes(opportunityId)
    ? board.completedIds
    : [...board.completedIds, opportunityId];

  if (board.mode === 'free') {
    return { ...board, completedIds };
  }

  const remaining = board.activeOffers.filter(
    (offer) => offer.opportunityId !== opportunityId,
  );
  const eligible = getEligibleOpportunities(catalog, board.activeVersion);
  const exclude = new Set<string>([
    ...remaining.map((o) => o.opportunityId),
    opportunityId,
  ]);
  const refill = pickOffersForDynamicBoard(
    eligible,
    board.currentDay,
    Math.max(0, DYNAMIC_SLOTS_MAX - remaining.length),
    exclude,
    rng,
  );

  return {
    ...board,
    activeOffers: [...remaining, ...refill],
    completedIds,
  };
}

export function getActiveOpportunityDetails(
  board: OpportunityBoardState,
  catalog: readonly Opportunity[],
): readonly (ActiveOffer & { readonly opportunity: Opportunity })[] {
  const byId = new Map<string, Opportunity>(catalog.map((op) => [op.id, op]));
  const result: (ActiveOffer & { readonly opportunity: Opportunity })[] = [];

  for (const offer of board.activeOffers) {
    const op = byId.get(offer.opportunityId);
    if (op !== undefined) {
      result.push({ ...offer, opportunity: op });
    }
  }

  return result;
}

export function resolveOpportunityOutcome(
  opportunity: Opportunity,
  outcomeType: string,
  rng: SeededRng,
): ResolvedOutcome {
  const chosen = opportunity.outcomes.find((o) => o.type === outcomeType);
  if (chosen === undefined) {
    throw new Error(
      `Unknown outcome "${outcomeType}" for opportunity "${opportunity.id}".`,
    );
  }

  const triggeredFlags: string[] = [];
  let cashMultiplier = 1;
  let extraHeat = 0;

  if (opportunity.twist !== undefined && rng.next() < opportunity.twist.chance) {
    triggeredFlags.push(opportunity.twist.id);
    if (opportunity.twist.id === 'police_chief_dog') {
      cashMultiplier = 2;
      extraHeat = 20;
    } else if (opportunity.twist.id === 'silent_alarm') {
      extraHeat = 12;
    } else if (opportunity.twist.id === 'dye_pack_leak') {
      cashMultiplier = 0.75;
      extraHeat = 8;
    }
  }

  return {
    opportunityId: opportunity.id,
    outcomeType: chosen.type,
    lootCash: Math.round(chosen.cash * cashMultiplier),
    isMarkedCash: chosen.isMarkedCash,
    heatDelta: (chosen.heat ?? 0) + extraHeat,
    statusDelta: chosen.status ?? 0,
    triggeredFlags,
  };
}
