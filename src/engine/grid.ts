import { GRID_HEIGHT, GRID_WIDTH, type TileType } from './balance.ts';

export type LocationId =
  | 'hideout'
  | 'pub'
  | 'weapon_shop'
  | 'bank'
  | 'kiosk'
  | 'dog_park'
  | 'duds_dave';

export interface GridPos {
  readonly x: number;
  readonly y: number;
}

export interface CityLocation {
  readonly id: LocationId;
  readonly name: string;
  readonly pos: GridPos;
  readonly description: string;
}

export interface CityGrid {
  readonly width: number;
  readonly height: number;
  readonly tiles: readonly (readonly TileType[])[];
  readonly locations: Readonly<Record<LocationId, CityLocation>>;
}

const DEFAULT_LAYOUT_ROWS: readonly string[] = [
  '##################',
  '###aK#########aB##',
  '#RRRRRRRRRRRRRRRR#',
  '#R#a##R#a##R##a#R#',
  '#R#aaaRaaaaRaaa#R#',
  '#R##a#R##a#R#a##R#',
  '#R#aP#R##a#R#aD#R#',
  '#RRRRRRRRRRRRRRRR#',
  '#R#a##R##a#R#a##R#',
  '#R#aaaRaaaaRaaa#R#',
  '#R##a#R#Fa#R#W##R#',
  '#RRRRRRRRRRRRRRRR#',
  '##Haa#############',
  '##################',
];

const LOCATION_META: Readonly<Record<string, Omit<CityLocation, 'pos'>>> = {
  H: {
    id: 'hideout',
    name: 'Unterschlupf',
    description: 'Sichere Basis zum Ausruhen und Abtauchen.',
  },
  P: {
    id: 'pub',
    name: 'Zum Rostigen Nagel',
    description: 'Gangster-Kneipe mit Schwarzem Brett und Infos.',
  },
  W: {
    id: 'weapon_shop',
    name: 'Eisen-Karl',
    description: 'Waffenladen & Ausrüstung für heikle Touren.',
  },
  K: {
    id: 'kiosk',
    name: 'Nacht-Kiosk',
    description: 'Pfandleihe und kleiner Not-Coup für flache Kassen.',
  },
  B: {
    id: 'bank',
    name: 'Zentralbank',
    description: 'Hochsicherheits-Ziel mit dickem Tresor und viel Hitze.',
  },
  D: {
    id: 'dog_park',
    name: 'Edel-Hundepark',
    description: 'Gepflegte Parkanlage für preisgekrönte Show-Pudel.',
  },
  F: {
    id: 'duds_dave',
    name: 'Duds-Dave',
    description: 'Fälscher im Hinterhof: Geldwäsche und falsche Pässe.',
  },
};

export function resolveLocationById(
  grid: CityGrid,
  locationId: string,
): CityLocation | undefined {
  if (!Object.hasOwn(grid.locations, locationId)) {
    return undefined;
  }
  return grid.locations[locationId as LocationId];
}

export function posKey(pos: GridPos): string {
  return `${pos.x},${pos.y}`;
}

export function samePos(a: GridPos, b: GridPos): boolean {
  return a.x === b.x && a.y === b.y;
}

export function manhattanDistance(a: GridPos, b: GridPos): number {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
}

export function isInBounds(grid: Pick<CityGrid, 'width' | 'height'>, pos: GridPos): boolean {
  return pos.x >= 0 && pos.x < grid.width && pos.y >= 0 && pos.y < grid.height;
}

export function getTile(grid: CityGrid, pos: GridPos): TileType | undefined {
  if (!isInBounds(grid, pos)) return undefined;
  return grid.tiles[pos.y]?.[pos.x];
}

export function getLocationAt(grid: CityGrid, pos: GridPos): CityLocation | undefined {
  for (const loc of Object.values(grid.locations)) {
    if (samePos(loc.pos, pos)) return loc;
  }
  return undefined;
}

export function getTilesOfType(grid: CityGrid, type: TileType): GridPos[] {
  const result: GridPos[] = [];
  for (let y = 0; y < grid.height; y += 1) {
    const row = grid.tiles[y];
    if (row === undefined) continue;
    for (let x = 0; x < grid.width; x += 1) {
      if (row[x] === type) {
        result.push({ x, y });
      }
    }
  }
  return result;
}

export function buildGridFromAscii(rows: readonly string[] = DEFAULT_LAYOUT_ROWS): CityGrid {
  if (rows.length !== GRID_HEIGHT) {
    throw new Error(`Expected ${GRID_HEIGHT} rows, got ${rows.length}.`);
  }

  const tiles: TileType[][] = [];
  const foundLocations: Partial<Record<LocationId, CityLocation>> = {};

  for (let y = 0; y < rows.length; y += 1) {
    const rowStr = rows[y];
    if (rowStr === undefined || rowStr.length !== GRID_WIDTH) {
      throw new Error(`Row ${y} must have length ${GRID_WIDTH}.`);
    }

    const rowTiles: TileType[] = [];
    for (let x = 0; x < rowStr.length; x += 1) {
      const ch = rowStr[x];
      if (ch === '#') {
        rowTiles.push('building');
      } else if (ch === 'R') {
        rowTiles.push('main_road');
      } else if (ch === 'a') {
        rowTiles.push('alley');
      } else if (ch !== undefined && ch in LOCATION_META) {
        const meta = LOCATION_META[ch];
        if (meta === undefined) {
          throw new Error(`Missing metadata for location symbol "${ch}".`);
        }
        if (foundLocations[meta.id] !== undefined) {
          throw new Error(`Duplicate location "${meta.id}" on grid.`);
        }
        foundLocations[meta.id] = { ...meta, pos: { x, y } };
        rowTiles.push('location');
      } else {
        throw new Error(`Unknown tile character "${String(ch)}" at (${x}, ${y}).`);
      }
    }
    tiles.push(rowTiles);
  }

  const requiredIds: readonly LocationId[] = [
    'hideout',
    'pub',
    'weapon_shop',
    'kiosk',
    'bank',
    'dog_park',
    'duds_dave',
  ];
  for (const id of requiredIds) {
    if (foundLocations[id] === undefined) {
      throw new Error(`Missing required location "${id}" in grid.`);
    }
  }

  return {
    width: GRID_WIDTH,
    height: GRID_HEIGHT,
    tiles,
    locations: foundLocations as Record<LocationId, CityLocation>,
  };
}

export const DEFAULT_CITY_GRID: CityGrid = buildGridFromAscii();
