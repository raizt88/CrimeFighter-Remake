/**
 * Zentrale Heat-, Bewegungs- und Ökonomie-Konstanten für das 18×14-Raster (v0.1).
 * Pure, deterministische Formeln ohne UI-, DOM- oder Zufalls-Abhängigkeiten.
 */

export const GRID_WIDTH = 18;
export const GRID_HEIGHT = 14;

export const DAILY_AP_BASE = 28;
export const NIGHT_RETREAT_HEAT_PENALTY = 5;
export const HEAT_PASSIVE_DECAY = 4;
export const HEAT_QUIET_DAY_EXTRA_DECAY = 6;

export const HEAT_MIN = 0;
export const HEAT_MAX = 100;
export const FAKE_PASS_MAX_HEAT = 60;
export const FAKE_PASS_MAX_DURABILITY = 2;
export const RAID_TRIGGER_HEAT = 100;
export const RAID_POST_ESCAPE_HEAT = 65;
export const RAID_BUSTED_HEAT = 45;
export const INSPECTION_COOLDOWN_STEPS = 3;
export const POST_COUP_ALERT_TICKS = 12;

export const VIP_DOG_BARKING_HEAT = 8;
export const BIO_STEAK_COST = 120;
export const POLICE_SCANNER_COST = 550;
export const TREAT_POUCH_COST = 260;

export const DUDS_DAVE_LAUNDER_CUT = 0.25;
export const DUDS_DAVE_FAKE_PASS_BASE_COST = 450;
export const MARKED_CASH_HEAT_BASE = 6;
export const MARKED_CASH_HEAT_PER_500 = 2;
export const MARKED_CASH_HEAT_MAX = 22;

export type TileType = 'building' | 'main_road' | 'alley' | 'location';
export type TransportMode = 'on_foot' | 'sports_car';
export type HeatTierId = 'calm' | 'watchful' | 'manhunt' | 'lockdown' | 'raid';

export interface HeatProfile {
  readonly tier: HeatTierId;
  readonly label: string;
  readonly minHeat: number;
  readonly maxHeat: number;
  readonly patrolCount: number;
  readonly undercoverCount: number;
  readonly visionRange: number;
  readonly checkChance: number;
  readonly bribeBaseCost: number;
  readonly undercoverRevealDistance: number;
}

const HEAT_PROFILES: readonly HeatProfile[] = [
  {
    tier: 'calm',
    label: 'Unauffällig',
    minHeat: 0,
    maxHeat: 19,
    patrolCount: 2,
    undercoverCount: 0,
    visionRange: 2,
    checkChance: 0.35,
    bribeBaseCost: 150,
    undercoverRevealDistance: 2,
  },
  {
    tier: 'watchful',
    label: 'Erhöhte Streife',
    minHeat: 20,
    maxHeat: 44,
    patrolCount: 3,
    undercoverCount: 1,
    visionRange: 3,
    checkChance: 0.65,
    bribeBaseCost: 300,
    undercoverRevealDistance: 2,
  },
  {
    tier: 'manhunt',
    label: 'Großfahndung',
    minHeat: 45,
    maxHeat: 69,
    patrolCount: 4,
    undercoverCount: 2,
    visionRange: 3,
    checkChance: 0.85,
    bribeBaseCost: 550,
    undercoverRevealDistance: 2,
  },
  {
    tier: 'lockdown',
    label: 'Ausnahmezustand',
    minHeat: 70,
    maxHeat: 99,
    patrolCount: 5,
    undercoverCount: 3,
    visionRange: 4,
    checkChance: 1.0,
    bribeBaseCost: 900,
    undercoverRevealDistance: 1,
  },
  {
    tier: 'raid',
    label: 'Razzia!',
    minHeat: 100,
    maxHeat: 100,
    patrolCount: 5,
    undercoverCount: 3,
    visionRange: 4,
    checkChance: 1.0,
    bribeBaseCost: 1200,
    undercoverRevealDistance: 1,
  },
];

export function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) {
    throw new RangeError(`Expected finite number, received ${String(value)}.`);
  }
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

export function clampHeat(heat: number): number {
  return Math.round(clamp(heat, HEAT_MIN, HEAT_MAX));
}

export function getHeatProfile(heat: number): HeatProfile {
  const normalized = clampHeat(heat);
  for (const profile of HEAT_PROFILES) {
    if (normalized >= profile.minHeat && normalized <= profile.maxHeat) {
      return profile;
    }
  }
  const fallback = HEAT_PROFILES[HEAT_PROFILES.length - 1];
  if (fallback === undefined) {
    throw new Error('HEAT_PROFILES cannot be empty.');
  }
  return fallback;
}

export function applyHeatDelta(
  currentHeat: number,
  delta: number,
): { readonly heat: number; readonly raidTriggered: boolean } {
  const next = clampHeat(clampHeat(currentHeat) + delta);
  return {
    heat: next,
    raidTriggered: next >= RAID_TRIGGER_HEAT,
  };
}

export function computeNightlyHeatDecay(
  currentHeat: number,
  committedCrimeToday: boolean,
): number {
  const decay = committedCrimeToday
    ? HEAT_PASSIVE_DECAY
    : HEAT_PASSIVE_DECAY + HEAT_QUIET_DAY_EXTRA_DECAY;
  return clampHeat(clampHeat(currentHeat) - decay);
}

/**
 * Ganzzahlige Felder pro AP-Tick:
 * - Zu Fuß: 1 Feld/AP auf Hauptstraße, Gasse und Ort.
 * - Sportwagen: 2 Felder/AP auf Hauptstraße und Ort; Gassen sind gesperrt (0).
 */
export function getTilesPerAp(transport: TransportMode, tileType: TileType): number {
  if (tileType === 'building') return 0;
  if (transport === 'on_foot') return 1;
  return tileType === 'alley' ? 0 : 2;
}

export function isTilePassable(transport: TransportMode, tileType: TileType): boolean {
  return getTilesPerAp(transport, tileType) > 0;
}

export function computeRouteApCost(tileStepCount: number, transport: TransportMode): number {
  if (!Number.isInteger(tileStepCount) || tileStepCount < 0) {
    throw new RangeError(`Invalid tile step count: ${String(tileStepCount)}.`);
  }
  if (tileStepCount === 0) return 0;
  return transport === 'sports_car' ? Math.ceil(tileStepCount / 2) : tileStepCount;
}

export function getUndercoverRevealDistance(
  heat: number,
  hasPoliceScanner: boolean,
): number {
  if (hasPoliceScanner) return Number.POSITIVE_INFINITY;
  return getHeatProfile(heat).undercoverRevealDistance;
}

export function getFakePassSuccessChance(
  heat: number,
  remainingDurability: number,
): number {
  if (remainingDurability <= 0) return 0;
  const normalized = clampHeat(heat);
  if (normalized >= FAKE_PASS_MAX_HEAT) return 0;
  return clamp(0.95 - normalized * 0.01, 0.25, 0.95);
}

export function getBribeCost(heat: number, isUndercover: boolean): number {
  const profile = getHeatProfile(heat);
  const normalized = clampHeat(heat);
  const undercoverPremium = isUndercover ? 200 : 0;
  return Math.round(profile.bribeBaseCost + normalized * 6 + undercoverPremium);
}

export function computeMarkedCashSpendHeat(amount: number): number {
  if (!Number.isFinite(amount) || amount < 0) {
    throw new RangeError(`Invalid marked cash amount: ${String(amount)}.`);
  }
  if (amount === 0) return 0;
  const raw =
    MARKED_CASH_HEAT_BASE +
    Math.floor(amount / 500) * MARKED_CASH_HEAT_PER_500;
  return Math.round(clamp(raw, MARKED_CASH_HEAT_BASE, MARKED_CASH_HEAT_MAX));
}

export function computeLaunderedPayout(markedAmount: number): {
  readonly cleanPayout: number;
  readonly fee: number;
} {
  if (!Number.isInteger(markedAmount) || markedAmount < 0) {
    throw new RangeError(`Invalid marked amount to launder: ${String(markedAmount)}.`);
  }
  const fee = Math.ceil(markedAmount * DUDS_DAVE_LAUNDER_CUT);
  return {
    cleanPayout: markedAmount - fee,
    fee,
  };
}

export function getFakePassPurchaseCost(heat: number): number {
  return Math.round(DUDS_DAVE_FAKE_PASS_BASE_COST + clampHeat(heat) * 5);
}
