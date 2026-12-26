import type { Opportunity } from '../data/opportunity.schema.ts';
import {
  DAILY_AP_BASE,
  getHeatProfile,
  type HeatProfile,
  type TileType,
  type TransportMode,
} from '../engine/balance.ts';
import {
  createGameSession,
  getActiveOffers,
  type GameSessionState,
} from '../engine/gameSession.ts';
import type { CityGrid, CityLocation, GridPos } from '../engine/grid.ts';
import type { NewspaperEdition } from '../engine/newspaper.ts';
import type { ActiveOffer, BoardMode } from '../engine/opportunityManager.ts';
import type { CrimeAlertState, PoliceUnit } from '../engine/police.ts';
import { CANVAS_HEIGHT, CANVAS_WIDTH } from './noirPalette.ts';

export type HudOfferDetail = ActiveOffer & { readonly opportunity: Opportunity };

export interface HoveredTileInfo {
  readonly pos: GridPos;
  readonly tile: TileType;
  readonly location?: CityLocation;
}

export interface HudSnapshot {
  readonly seed: number;
  readonly day: number;
  readonly maxDays: number;
  readonly apRemaining: number;
  readonly apMax: number;
  readonly cash: number;
  readonly markedCash: number;
  readonly status: number;
  readonly heat: number;
  readonly heatProfile: HeatProfile;
  readonly fakePassDurability: number;
  readonly transport: TransportMode;
  readonly boardMode: BoardMode;
  readonly newspaper: NewspaperEdition;
  readonly hasPoliceScanner: boolean;
  readonly ownedItemIds: readonly string[];
  readonly bioSteaks: number;
  readonly vipDog: GameSessionState['vipDog'];
  readonly playerPos: GridPos;
  readonly grid: CityGrid;
  readonly policeUnits: readonly PoliceUnit[];
  readonly crimeAlert: CrimeAlertState | null;
  readonly activeOffers: readonly HudOfferDetail[];
}

export function snapshotFromSession(session: GameSessionState): HudSnapshot {
  return {
    seed: session.seed,
    day: session.day,
    maxDays: session.maxDays,
    apRemaining: session.patrol.apRemaining,
    apMax: DAILY_AP_BASE + session.newspaper.todayEvent.bonusAp,
    cash: session.patrol.cash,
    markedCash: session.markedCash,
    status: session.status,
    heat: session.patrol.heat,
    heatProfile: getHeatProfile(session.patrol.heat),
    fakePassDurability: session.patrol.fakePassDurability,
    transport: session.patrol.transport,
    boardMode: session.board.mode,
    newspaper: session.newspaper,
    hasPoliceScanner: session.patrol.hasPoliceScanner,
    ownedItemIds: session.ownedItemIds,
    bioSteaks: session.bioSteaks,
    vipDog: session.vipDog,
    playerPos: session.patrol.pos,
    grid: session.grid,
    policeUnits: session.patrol.policeUnits,
    crimeAlert: session.patrol.crimeAlert,
    activeOffers: getActiveOffers(session),
  };
}

export function createInitialHudSnapshot(seed = 1993): HudSnapshot {
  return snapshotFromSession(createGameSession(seed));
}

/**
 * Größter ganzzahliger Faktor für knackiges Pixel-Scaling ohne Mixels (min. 1×).
 */
export function computeIntegerCanvasScale(
  availableWidth: number,
  availableHeight: number,
): number {
  if (!Number.isFinite(availableWidth) || !Number.isFinite(availableHeight)) {
    return 1;
  }
  const scaleX = Math.floor(availableWidth / CANVAS_WIDTH);
  const scaleY = Math.floor(availableHeight / CANVAS_HEIGHT);
  return Math.max(1, Math.min(scaleX, scaleY));
}
