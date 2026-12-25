import {
  computeRouteApCost,
  isTilePassable,
  type TransportMode,
} from './balance.ts';
import {
  getTile,
  isInBounds,
  manhattanDistance,
  posKey,
  samePos,
  type CityGrid,
  type GridPos,
} from './grid.ts';
import { getVisionCone, type PoliceUnit } from './police.ts';

export type TileDanger =
  | 'safe'
  | 'undercover_unknown'
  | 'vision_cone'
  | 'patrol';

export interface RouteTilePreview {
  readonly pos: GridPos;
  readonly danger: TileDanger;
}

export interface RoutePreview {
  readonly reachable: boolean;
  readonly path: readonly GridPos[];
  readonly tileCount: number;
  readonly apCost: number;
  readonly tiles: readonly RouteTilePreview[];
  readonly dangerTileCount: number;
  readonly maxDanger: TileDanger;
}

export interface RouteOptions {
  readonly transport: TransportMode;
  readonly policeUnits?: readonly PoliceUnit[];
  readonly heat?: number;
  readonly avoidVisibleDanger?: boolean;
}

const CARDINAL_DELTAS: readonly GridPos[] = [
  { x: 0, y: -1 },
  { x: 1, y: 0 },
  { x: 0, y: 1 },
  { x: -1, y: 0 },
];

const DANGER_RANK: Readonly<Record<TileDanger, number>> = {
  safe: 0,
  undercover_unknown: 1,
  vision_cone: 2,
  patrol: 3,
};

function mergeDanger(a: TileDanger, b: TileDanger): TileDanger {
  return DANGER_RANK[b] > DANGER_RANK[a] ? b : a;
}

export function buildDangerMap(
  grid: CityGrid,
  policeUnits: readonly PoliceUnit[],
  heat: number,
): ReadonlyMap<string, TileDanger> {
  const map = new Map<string, TileDanger>();

  const setMax = (pos: GridPos, danger: TileDanger): void => {
    const key = posKey(pos);
    const current = map.get(key) ?? 'safe';
    const next = mergeDanger(current, danger);
    if (next !== 'safe') {
      map.set(key, next);
    }
  };

  for (const unit of policeUnits) {
    if (!unit.isRevealed) {
      // Unenttarnte Zivilstreifen zeigen nur ihren Standort als '?'-Verdacht, keinen Kegel.
      setMax(unit.pos, 'undercover_unknown');
      continue;
    }

    setMax(unit.pos, 'patrol');
    const cone = getVisionCone(grid, unit, heat);
    for (const tile of cone) {
      setMax(tile, 'vision_cone');
    }
  }

  return map;
}

export function computeRoutePreview(
  grid: CityGrid,
  start: GridPos,
  target: GridPos,
  options: RouteOptions,
): RoutePreview {
  const unreachable: RoutePreview = {
    reachable: false,
    path: [],
    tileCount: 0,
    apCost: 0,
    tiles: [],
    dangerTileCount: 0,
    maxDanger: 'safe',
  };

  if (!isInBounds(grid, start) || !isInBounds(grid, target)) {
    return unreachable;
  }

  const targetTile = getTile(grid, target);
  if (targetTile === undefined || !isTilePassable(options.transport, targetTile)) {
    return unreachable;
  }

  if (samePos(start, target)) {
    return {
      reachable: true,
      path: [],
      tileCount: 0,
      apCost: 0,
      tiles: [],
      dangerTileCount: 0,
      maxDanger: 'safe',
    };
  }

  const dangerMap = buildDangerMap(
    grid,
    options.policeUnits ?? [],
    options.heat ?? 0,
  );
  const avoidDanger = options.avoidVisibleDanger ?? false;

  const startKey = posKey(start);
  const targetKey = posKey(target);

  const openSet = new Set<string>([startKey]);
  const posByKey = new Map<string, GridPos>([[startKey, start]]);
  const cameFrom = new Map<string, string>();
  const gScore = new Map<string, number>([[startKey, 0]]);
  const fScore = new Map<string, number>([
    [startKey, manhattanDistance(start, target)],
  ]);

  while (openSet.size > 0) {
    let currentKey: string | undefined;
    let lowestF = Number.POSITIVE_INFINITY;

    for (const candidateKey of openSet) {
      const score = fScore.get(candidateKey) ?? Number.POSITIVE_INFINITY;
      if (score < lowestF) {
        lowestF = score;
        currentKey = candidateKey;
      }
    }

    if (currentKey === undefined) break;
    if (currentKey === targetKey) {
      const reversed: GridPos[] = [];
      let traceKey: string | undefined = targetKey;
      while (traceKey !== undefined && traceKey !== startKey) {
        const pos = posByKey.get(traceKey);
        if (pos !== undefined) {
          reversed.push(pos);
        }
        traceKey = cameFrom.get(traceKey);
      }
      const path = reversed.reverse();
      let maxDanger: TileDanger = 'safe';
      let dangerTileCount = 0;

      const tiles: RouteTilePreview[] = path.map((pos) => {
        const tileType = getTile(grid, pos);
        const rawDanger =
          tileType === 'main_road'
            ? (dangerMap.get(posKey(pos)) ?? 'safe')
            : 'safe';
        if (rawDanger !== 'safe') {
          dangerTileCount += 1;
          maxDanger = mergeDanger(maxDanger, rawDanger);
        }
        return { pos, danger: rawDanger };
      });

      return {
        reachable: true,
        path,
        tileCount: path.length,
        apCost: computeRouteApCost(path.length, options.transport),
        tiles,
        dangerTileCount,
        maxDanger,
      };
    }

    openSet.delete(currentKey);
    const currentPos = posByKey.get(currentKey);
    if (currentPos === undefined) continue;
    const currentG = gScore.get(currentKey) ?? Number.POSITIVE_INFINITY;

    for (const delta of CARDINAL_DELTAS) {
      const neighbor: GridPos = {
        x: currentPos.x + delta.x,
        y: currentPos.y + delta.y,
      };
      const tile = getTile(grid, neighbor);
      if (tile === undefined || !isTilePassable(options.transport, tile)) {
        continue;
      }

      const neighborKey = posKey(neighbor);
      let stepPenalty = 1;
      if (avoidDanger && tile === 'main_road') {
        const d = dangerMap.get(neighborKey) ?? 'safe';
        if (d === 'patrol') stepPenalty += 8;
        else if (d === 'vision_cone') stepPenalty += 4;
        else if (d === 'undercover_unknown') stepPenalty += 2;
      }

      const tentativeG = currentG + stepPenalty;
      const bestNeighborG = gScore.get(neighborKey) ?? Number.POSITIVE_INFINITY;
      if (tentativeG < bestNeighborG) {
        posByKey.set(neighborKey, neighbor);
        cameFrom.set(neighborKey, currentKey);
        gScore.set(neighborKey, tentativeG);
        fScore.set(neighborKey, tentativeG + manhattanDistance(neighbor, target));
        openSet.add(neighborKey);
      }
    }
  }

  return unreachable;
}
