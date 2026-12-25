import { OPPORTUNITY_CATALOG } from '../data/catalog.ts';
import type { Opportunity } from '../data/opportunity.schema.ts';
import {
  DAILY_AP_BASE,
  getHeatProfile,
  type HeatProfile,
  type TileType,
  type TransportMode,
} from '../engine/balance.ts';
import {
  DEFAULT_CITY_GRID,
  type CityGrid,
  type CityLocation,
  type GridPos,
} from '../engine/grid.ts';
import {
  createOpportunityBoard,
  getActiveOpportunityDetails,
  type ActiveOffer,
  type BoardMode,
} from '../engine/opportunityManager.ts';
import { spawnPoliceUnits, type PoliceUnit } from '../engine/police.ts';
import { createRng } from '../engine/rng.ts';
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
  readonly transport: TransportMode;
  readonly boardMode: BoardMode;
  readonly playerPos: GridPos;
  readonly grid: CityGrid;
  readonly policeUnits: readonly PoliceUnit[];
  readonly activeOffers: readonly HudOfferDetail[];
}

export function createInitialHudSnapshot(seed = 1993): HudSnapshot {
  const rng = createRng(seed);
  const grid = DEFAULT_CITY_GRID;
  const hideoutPos = grid.locations.hideout.pos;
  const heat = 0;

  const board = createOpportunityBoard(
    OPPORTUNITY_CATALOG,
    {
      mode: 'dynamic',
      activeVersion: 'v0.1',
      startDay: 1,
    },
    rng,
  );

  return {
    seed,
    day: 1,
    maxDays: 14,
    apRemaining: DAILY_AP_BASE,
    apMax: DAILY_AP_BASE,
    cash: 600,
    markedCash: 0,
    status: 0,
    heat,
    heatProfile: getHeatProfile(heat),
    transport: 'on_foot',
    boardMode: board.mode,
    playerPos: hideoutPos,
    grid,
    policeUnits: spawnPoliceUnits(grid, heat, rng, {
      avoidPos: hideoutPos,
    }),
    activeOffers: getActiveOpportunityDetails(board, OPPORTUNITY_CATALOG),
  };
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
