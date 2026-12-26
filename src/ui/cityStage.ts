import {
  Application,
  Container,
  Graphics,
  Rectangle,
  type FederatedPointerEvent,
  type Ticker,
} from 'pixi.js';
import {
  getLocationAt,
  getTile,
  type CityGrid,
  type CityLocation,
  type GridPos,
  type LocationId,
} from '../engine/grid.ts';
import type { RoutePreview } from '../engine/pathfinding.ts';
import { getVisionCone, type PoliceUnit } from '../engine/police.ts';
import { createRng } from '../engine/rng.ts';
import type { HoveredTileInfo, HudSnapshot } from './gameSnapshot.ts';
import {
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  MAP_OFFSET_X,
  MAP_OFFSET_Y,
  MAP_PIXEL_HEIGHT,
  MAP_PIXEL_WIDTH,
  NOIR_INT,
  TILE_SIZE,
} from './noirPalette.ts';
import { enqueuePixiLifecycle } from './pixiLifecycle.ts';

export interface CityStageOptions {
  readonly onTileHover?: (info: HoveredTileInfo | null) => void;
  readonly onTileClick?: (pos: GridPos) => void;
}

export interface CityStageController {
  update(snapshot: HudSnapshot, routePreview: RoutePreview | null): void;
  destroy(): void;
}

interface SirenPulse {
  readonly red: Graphics;
  readonly blue: Graphics;
  readonly phase: number;
}

interface RainDrop {
  readonly sprite: Graphics;
  x: number;
  y: number;
  readonly speedY: number;
  readonly speedX: number;
}

const LOCATION_STYLE: Readonly<
  Record<LocationId, { readonly roof: number; readonly accent: number }>
> = {
  hideout: { roof: NOIR_INT.tealShadow, accent: NOIR_INT.hideoutGreen },
  pub: { roof: NOIR_INT.plumNeon, accent: NOIR_INT.sodiumGlow },
  weapon_shop: { roof: NOIR_INT.crimsonDark, accent: NOIR_INT.sirenRed },
  kiosk: { roof: NOIR_INT.policeDeep, accent: NOIR_INT.neonCyan },
  bank: { roof: NOIR_INT.amberDeep, accent: NOIR_INT.brassLight },
  dog_park: { roof: NOIR_INT.tealShadow, accent: NOIR_INT.moneyGreen },
  duds_dave: { roof: NOIR_INT.amberDeep, accent: NOIR_INT.markedAmber },
};

function clearLayer(layer: Container): void {
  const children = layer.removeChildren();
  for (const child of children) {
    child.destroy({ children: true });
  }
}

function drawBackdrop(layer: Container, seed: number): void {
  const rng = createRng(seed + 77);
  const bg = new Graphics();

  bg.rect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT).fill(NOIR_INT.voidBlack);

  const sideStrips = [
    { startX: 0, width: MAP_OFFSET_X - 4 },
    {
      startX: MAP_OFFSET_X + MAP_PIXEL_WIDTH + 4,
      width: CANVAS_WIDTH - (MAP_OFFSET_X + MAP_PIXEL_WIDTH + 4),
    },
  ];

  for (const strip of sideStrips) {
    for (let y = 8; y < CANVAS_HEIGHT - 8; y += 26) {
      const w = strip.width - 12 - rng.nextInt(0, 14);
      const h = 18 + rng.nextInt(0, 4);
      const x = strip.startX === 0 ? strip.startX + 4 : strip.startX + 8;
      bg.rect(x, y, w, h).fill(NOIR_INT.inkSlate);
      bg.rect(x, y, w, 1).fill(NOIR_INT.nightIndigo);

      for (let wx = x + 4; wx < x + w - 4; wx += 7) {
        if (rng.next() < 0.32) {
          const wy = y + 5 + rng.nextInt(0, 6);
          const winColor = rng.next() < 0.2 ? NOIR_INT.amberWarm : NOIR_INT.asphaltWet;
          bg.rect(wx, wy, 2, 3).fill(winColor);
        }
      }
    }
  }

  bg.rect(
    MAP_OFFSET_X - 2,
    MAP_OFFSET_Y - 2,
    MAP_PIXEL_WIDTH + 4,
    MAP_PIXEL_HEIGHT + 4,
  )
    .fill(NOIR_INT.inkSlate)
    .stroke({ width: 1, color: NOIR_INT.curbDark, alignment: 0 });

  layer.addChild(bg);
}

function drawLocationEmblem(g: Graphics, loc: CityLocation, px: number, py: number): void {
  const style = LOCATION_STYLE[loc.id];

  g.rect(px + 1, py + 1, TILE_SIZE - 2, TILE_SIZE - 2).fill(style.roof);
  g.rect(px + 1, py + 1, TILE_SIZE - 2, 2).fill(style.accent);
  g.rect(px + 1, py + TILE_SIZE - 3, TILE_SIZE - 2, 2).fill(NOIR_INT.voidBlack);

  if (loc.id === 'hideout') {
    g.rect(px + 7, py + 4, 2, 2).fill(NOIR_INT.brassLight);
    g.rect(px + 5, py + 6, 6, 2).fill(NOIR_INT.hideoutGreen);
    g.rect(px + 6, py + 8, 4, 4).fill(NOIR_INT.nightIndigo);
    g.rect(px + 7, py + 9, 2, 3).fill(NOIR_INT.sodiumGlow);
  } else if (loc.id === 'pub') {
    g.rect(px + 4, py + 5, 8, 2).fill(NOIR_INT.sodiumGlow);
    g.rect(px + 5, py + 8, 6, 1).fill(NOIR_INT.chalkWhite);
    g.rect(px + 6, py + 10, 4, 2).fill(NOIR_INT.amberWarm);
  } else if (loc.id === 'weapon_shop') {
    g.rect(px + 7, py + 4, 2, 8).fill(NOIR_INT.sirenRed);
    g.rect(px + 4, py + 7, 8, 2).fill(NOIR_INT.sirenRed);
    g.rect(px + 7, py + 7, 2, 2).fill(NOIR_INT.chalkWhite);
  } else if (loc.id === 'kiosk') {
    g.rect(px + 3, py + 5, 10, 2).fill(NOIR_INT.neonCyan);
    g.rect(px + 5, py + 5, 2, 2).fill(NOIR_INT.chalkWhite);
    g.rect(px + 9, py + 5, 2, 2).fill(NOIR_INT.chalkWhite);
    g.rect(px + 5, py + 8, 6, 4).fill(NOIR_INT.amberDeep);
  } else if (loc.id === 'bank') {
    g.rect(px + 3, py + 5, 10, 1).fill(NOIR_INT.brassLight);
    g.rect(px + 4, py + 7, 2, 5).fill(NOIR_INT.paperIvory);
    g.rect(px + 7, py + 7, 2, 5).fill(NOIR_INT.paperIvory);
    g.rect(px + 10, py + 7, 2, 5).fill(NOIR_INT.paperIvory);
  } else if (loc.id === 'dog_park') {
    g.rect(px + 3, py + 5, 10, 7).fill(NOIR_INT.hideoutGreen);
    g.rect(px + 5, py + 7, 2, 2).fill(NOIR_INT.chalkWhite);
    g.rect(px + 6, py + 9, 4, 2).fill(NOIR_INT.chalkWhite);
    g.rect(px + 9, py + 6, 2, 2).fill(NOIR_INT.paperIvory);
  } else if (loc.id === 'duds_dave') {
    g.rect(px + 4, py + 5, 8, 7).fill(NOIR_INT.paperMuted);
    g.rect(px + 5, py + 6, 6, 2).fill(NOIR_INT.markedAmber);
    g.rect(px + 5, py + 9, 3, 2).fill(NOIR_INT.moneyGreen);
    g.rect(px + 9, py + 9, 2, 2).fill(NOIR_INT.crimsonAlert);
  }
}

function drawCityGrid(layer: Container, grid: CityGrid, seed: number): void {
  const rng = createRng(seed + 13);
  const g = new Graphics();

  for (let y = 0; y < grid.height; y += 1) {
    for (let x = 0; x < grid.width; x += 1) {
      const tile = getTile(grid, { x, y });
      const px = MAP_OFFSET_X + x * TILE_SIZE;
      const py = MAP_OFFSET_Y + y * TILE_SIZE;

      if (tile === 'building') {
        g.rect(px, py, TILE_SIZE, TILE_SIZE).fill(NOIR_INT.nightIndigo);
        g.rect(px + 1, py + 1, TILE_SIZE - 2, TILE_SIZE - 2).fill(NOIR_INT.inkSlate);
        g.rect(px + 1, py + 1, TILE_SIZE - 2, 1).fill(NOIR_INT.curbDark);

        if (rng.next() < 0.45) {
          const wx = px + 4 + rng.nextInt(0, 5);
          const wy = py + 5 + rng.nextInt(0, 5);
          const color = rng.next() < 0.25 ? NOIR_INT.amberWarm : NOIR_INT.asphaltMid;
          g.rect(wx, wy, 2, 2).fill(color);
        }
        continue;
      }

      if (tile === 'main_road') {
        g.rect(px, py, TILE_SIZE, TILE_SIZE).fill(NOIR_INT.asphaltMid);
        const leftRoad = getTile(grid, { x: x - 1, y }) === 'main_road';
        const rightRoad = getTile(grid, { x: x + 1, y }) === 'main_road';
        const upRoad = getTile(grid, { x, y: y - 1 }) === 'main_road';
        const downRoad = getTile(grid, { x, y: y + 1 }) === 'main_road';

        if ((leftRoad || rightRoad) && !(upRoad && downRoad)) {
          g.rect(px + 2, py + 7, 4, 2).fill(NOIR_INT.slateMid);
          g.rect(px + 10, py + 7, 4, 2).fill(NOIR_INT.slateMid);
        } else if ((upRoad || downRoad) && !(leftRoad && rightRoad)) {
          g.rect(px + 7, py + 2, 2, 4).fill(NOIR_INT.slateMid);
          g.rect(px + 7, py + 10, 2, 4).fill(NOIR_INT.slateMid);
        } else {
          g.rect(px + 2, py + 2, TILE_SIZE - 4, TILE_SIZE - 4).fill(NOIR_INT.asphaltWet);
          g.rect(px + 6, py + 6, 4, 4).fill(NOIR_INT.asphaltMid);
        }
        continue;
      }

      if (tile === 'alley') {
        g.rect(px, py, TILE_SIZE, TILE_SIZE).fill(NOIR_INT.alleyStone);
        g.rect(px + 2, py + 2, 2, 2).fill(NOIR_INT.nightIndigo);
        g.rect(px + 11, py + 9, 2, 2).fill(NOIR_INT.tealShadow);
        continue;
      }

      if (tile === 'location') {
        g.rect(px, py, TILE_SIZE, TILE_SIZE).fill(NOIR_INT.asphaltMid);
        const loc = getLocationAt(grid, { x, y });
        if (loc !== undefined) {
          drawLocationEmblem(g, loc, px, py);
        }
      }
    }
  }

  layer.addChild(g);
}

function drawRoutePreview(
  layer: Container,
  snapshot: HudSnapshot,
  routePreview: RoutePreview | null,
): void {
  clearLayer(layer);
  if (routePreview === null || !routePreview.reachable || routePreview.tiles.length === 0) {
    return;
  }

  const g = new Graphics();
  const affordable = routePreview.apCost <= snapshot.apRemaining;

  for (let i = 0; i < routePreview.tiles.length; i += 1) {
    const step = routePreview.tiles[i];
    if (step === undefined) continue;

    const cx = MAP_OFFSET_X + step.pos.x * TILE_SIZE;
    const cy = MAP_OFFSET_Y + step.pos.y * TILE_SIZE;
    const isTarget = i === routePreview.tiles.length - 1;

    const color =
      !affordable
        ? NOIR_INT.crimsonAlert
        : step.danger === 'patrol' || step.danger === 'vision_cone'
          ? NOIR_INT.sirenRed
          : step.danger === 'undercover_unknown'
            ? NOIR_INT.markedAmber
            : NOIR_INT.hideoutGreen;

    g.rect(cx + 5, cy + 5, 6, 6).fill({ color, alpha: affordable ? 0.55 : 0.45 });
    g.rect(cx + 6, cy + 6, 4, 4).fill({
      color: isTarget ? NOIR_INT.chalkWhite : color,
      alpha: 0.9,
    });

    if (isTarget) {
      g.rect(cx + 1, cy + 1, TILE_SIZE - 2, TILE_SIZE - 2).stroke({
        width: 1,
        color: affordable ? NOIR_INT.brassLight : NOIR_INT.sirenRed,
        alignment: 1,
      });
    }
  }

  layer.addChild(g);
}

function drawOfferMarkers(layer: Container, snapshot: HudSnapshot): Graphics[] {
  const pulseFrames: Graphics[] = [];
  const seenLocations = new Set<string>();

  for (const offer of snapshot.activeOffers) {
    const locId = offer.opportunity.location;
    if (seenLocations.has(locId)) continue;
    seenLocations.add(locId);

    const loc = Object.values(snapshot.grid.locations).find((l) => l.id === locId);
    if (loc === undefined) continue;

    const lx = MAP_OFFSET_X + loc.pos.x * TILE_SIZE;
    const ly = MAP_OFFSET_Y + loc.pos.y * TILE_SIZE;

    const ring = new Graphics()
      .rect(lx, ly, TILE_SIZE, TILE_SIZE)
      .stroke({ width: 1, color: NOIR_INT.sodiumGlow, alignment: 0 });
    layer.addChild(ring);
    pulseFrames.push(ring);
  }

  return pulseFrames;
}

function drawPoliceAndPlayer(
  layer: Container,
  snapshot: HudSnapshot,
): { readonly sirenPulses: SirenPulse[]; readonly offerPulses: Graphics[] } {
  clearLayer(layer);

  const offerPulses = drawOfferMarkers(layer, snapshot);
  const coneGraphics = new Graphics();
  const unitGraphics = new Graphics();
  const glowLayer = new Container();
  const pulses: SirenPulse[] = [];

  if (snapshot.crimeAlert !== null && snapshot.crimeAlert.ticksRemaining > 0) {
    const ax = MAP_OFFSET_X + snapshot.crimeAlert.pos.x * TILE_SIZE;
    const ay = MAP_OFFSET_Y + snapshot.crimeAlert.pos.y * TILE_SIZE;
    coneGraphics
      .rect(ax, ay, TILE_SIZE, TILE_SIZE)
      .stroke({ width: 2, color: NOIR_INT.sirenRed, alignment: 0 });
  }

  for (let i = 0; i < snapshot.policeUnits.length; i += 1) {
    const unit: PoliceUnit | undefined = snapshot.policeUnits[i];
    if (unit === undefined) continue;

    const ux = MAP_OFFSET_X + unit.pos.x * TILE_SIZE;
    const uy = MAP_OFFSET_Y + unit.pos.y * TILE_SIZE;

    if (!unit.isRevealed) {
      // Unenttarnte Zivilstreife: diskreter bernsteinfarbener '?'-Pixelmarker ohne Blaulicht/Kegel.
      unitGraphics.rect(ux + 3, uy + 3, 10, 10).fill(NOIR_INT.voidBlack);
      unitGraphics.rect(ux + 4, uy + 4, 8, 8).fill(NOIR_INT.amberDeep);
      unitGraphics.rect(ux + 6, uy + 5, 4, 1).fill(NOIR_INT.brassLight);
      unitGraphics.rect(ux + 9, uy + 6, 1, 2).fill(NOIR_INT.brassLight);
      unitGraphics.rect(ux + 7, uy + 8, 2, 1).fill(NOIR_INT.brassLight);
      unitGraphics.rect(ux + 7, uy + 10, 2, 1).fill(NOIR_INT.brassLight);
      continue;
    }

    const cone = getVisionCone(snapshot.grid, unit, snapshot.heat);
    for (const tile of cone) {
      const cx = MAP_OFFSET_X + tile.x * TILE_SIZE;
      const cy = MAP_OFFSET_Y + tile.y * TILE_SIZE;
      coneGraphics
        .rect(cx + 2, cy + 2, TILE_SIZE - 4, TILE_SIZE - 4)
        .fill({ color: NOIR_INT.sirenRed, alpha: 0.24 });
      coneGraphics
        .rect(cx + 2, cy + 2, TILE_SIZE - 4, 1)
        .fill({ color: NOIR_INT.sirenRed, alpha: 0.45 });
    }

    unitGraphics.rect(ux + 2, uy + 4, 12, 8).fill(NOIR_INT.voidBlack);
    unitGraphics.rect(ux + 3, uy + 5, 10, 6).fill(NOIR_INT.policeDeep);
    unitGraphics.rect(ux + 4, uy + 6, 8, 2).fill(NOIR_INT.rainMist);

    const redGlow = new Graphics()
      .rect(ux + 2, uy + 3, 5, 3)
      .fill(NOIR_INT.sirenRed)
      .rect(ux + 0, uy + 2, 9, 9)
      .fill({ color: NOIR_INT.sirenRed, alpha: 0.18 });
    const blueGlow = new Graphics()
      .rect(ux + 9, uy + 3, 5, 3)
      .fill(NOIR_INT.sirenBlue)
      .rect(ux + 7, uy + 2, 9, 9)
      .fill({ color: NOIR_INT.sirenBlue, alpha: 0.18 });

    glowLayer.addChild(redGlow, blueGlow);
    pulses.push({ red: redGlow, blue: blueGlow, phase: i * 1.7 });
  }

  layer.addChild(coneGraphics, unitGraphics, glowLayer);

  // Spielerfigur mit klarer dunkler Kontur & kleinem Dach-Pfeil (auch auf dem Unterschlupf erkennbar)
  const px = MAP_OFFSET_X + snapshot.playerPos.x * TILE_SIZE;
  const py = MAP_OFFSET_Y + snapshot.playerPos.y * TILE_SIZE;
  const player = new Graphics()
    .rect(px + 2, py + 2, 12, 12)
    .fill({ color: NOIR_INT.sodiumGlow, alpha: 0.25 })
    .rect(px + 4, py + 3, 8, 10)
    .fill(NOIR_INT.voidBlack)
    .rect(px + 5, py + 4, 6, 8)
    .fill(NOIR_INT.chalkWhite)
    .rect(px + 6, py + 5, 4, 2)
    .fill(NOIR_INT.voidBlack)
    .rect(px + 6, py + 7, 4, 4)
    .fill(NOIR_INT.sodiumGlow)
    .rect(px + 6, py - 1, 4, 2)
    .fill(NOIR_INT.chalkWhite);

  layer.addChild(player);
  return { sirenPulses: pulses, offerPulses };
}

function createRainLayer(seed: number): { readonly layer: Container; readonly drops: RainDrop[] } {
  const rng = createRng(seed + 404);
  const layer = new Container();
  layer.eventMode = 'none';
  const drops: RainDrop[] = [];

  for (let i = 0; i < 42; i += 1) {
    const length = rng.nextInt(4, 9);
    const sprite = new Graphics()
      .moveTo(0, 0)
      .lineTo(-2, length)
      .stroke({ width: 1, color: NOIR_INT.rainMist, alpha: 0.18 });

    const x = rng.nextInt(0, CANVAS_WIDTH - 1);
    const y = rng.nextInt(0, CANVAS_HEIGHT - 1);
    sprite.position.set(x, y);
    layer.addChild(sprite);

    drops.push({
      sprite,
      x,
      y,
      speedY: 72 + rng.next() * 48,
      speedX: -18 - rng.next() * 10,
    });
  }

  return { layer, drops };
}

export function mountCityStage(
  host: HTMLElement,
  initialSnapshot: HudSnapshot,
  options?: CityStageOptions,
): CityStageController {
  let destroyed = false;
  let app: Application | null = null;
  let tickHandler: ((ticker: Ticker) => void) | null = null;
  let onMove: ((event: FederatedPointerEvent) => void) | null = null;
  let onOut: (() => void) | null = null;
  let onTap: ((event: FederatedPointerEvent) => void) | null = null;
  let lastHoverKey = '';

  let currentSnapshot = initialSnapshot;
  let currentPreview: RoutePreview | null = null;
  let previewLayer: Container | null = null;
  let actorsLayer: Container | null = null;
  let sirenPulses: SirenPulse[] = [];
  let offerPulses: Graphics[] = [];

  const syncDynamicLayers = () => {
    if (previewLayer === null || actorsLayer === null) return;
    drawRoutePreview(previewLayer, currentSnapshot, currentPreview);
    const nextActors = drawPoliceAndPlayer(actorsLayer, currentSnapshot);
    sirenPulses = nextActors.sirenPulses;
    offerPulses = nextActors.offerPulses;
  };

  const toGridPos = (globalX: number, globalY: number): GridPos | null => {
    const gx = Math.floor((globalX - MAP_OFFSET_X) / TILE_SIZE);
    const gy = Math.floor((globalY - MAP_OFFSET_Y) / TILE_SIZE);
    if (getTile(currentSnapshot.grid, { x: gx, y: gy }) === undefined) {
      return null;
    }
    return { x: gx, y: gy };
  };

  const initPromise = enqueuePixiLifecycle(async () => {
    if (destroyed) return;

    const nextApp = new Application();
    await nextApp.init({
      width: CANVAS_WIDTH,
      height: CANVAS_HEIGHT,
      background: NOIR_INT.voidBlack,
      antialias: false,
      resolution: 1,
      autoDensity: false,
      roundPixels: true,
    });

    if (destroyed) {
      nextApp.destroy({ removeView: true, releaseGlobalResources: true }, { children: true });
      return;
    }

    app = nextApp;
    nextApp.canvas.className = 'pixel-canvas';
    nextApp.canvas.setAttribute('aria-label', 'Crime Fighter Stadtkarte 480 mal 270');
    host.replaceChildren(nextApp.canvas);

    const backdropLayer = new Container();
    backdropLayer.eventMode = 'none';
    drawBackdrop(backdropLayer, currentSnapshot.seed);

    const cityLayer = new Container();
    cityLayer.eventMode = 'none';
    drawCityGrid(cityLayer, currentSnapshot.grid, currentSnapshot.seed);

    previewLayer = new Container();
    previewLayer.eventMode = 'none';

    actorsLayer = new Container();
    actorsLayer.eventMode = 'none';

    syncDynamicLayers();

    const hoverReticle = new Graphics()
      .rect(0, 0, TILE_SIZE, TILE_SIZE)
      .stroke({ width: 1, color: NOIR_INT.brassLight, alignment: 1 });
    hoverReticle.visible = false;
    hoverReticle.eventMode = 'none';

    const { layer: rainLayer, drops } = createRainLayer(currentSnapshot.seed);

    nextApp.stage.eventMode = 'static';
    nextApp.stage.cursor = 'pointer';
    nextApp.stage.hitArea = new Rectangle(
      MAP_OFFSET_X,
      MAP_OFFSET_Y,
      MAP_PIXEL_WIDTH,
      MAP_PIXEL_HEIGHT,
    );

    nextApp.stage.addChild(
      backdropLayer,
      cityLayer,
      previewLayer,
      actorsLayer,
      hoverReticle,
      rainLayer,
    );

    onMove = (event: FederatedPointerEvent) => {
      const pos = toGridPos(event.global.x, event.global.y);
      if (pos === null) {
        if (lastHoverKey !== '') {
          lastHoverKey = '';
          hoverReticle.visible = false;
          options?.onTileHover?.(null);
        }
        return;
      }

      const key = `${pos.x},${pos.y}`;
      if (key === lastHoverKey) return;
      lastHoverKey = key;

      hoverReticle.position.set(
        MAP_OFFSET_X + pos.x * TILE_SIZE,
        MAP_OFFSET_Y + pos.y * TILE_SIZE,
      );
      hoverReticle.visible = true;

      const tile = getTile(currentSnapshot.grid, pos);
      if (tile === undefined) return;
      const loc = getLocationAt(currentSnapshot.grid, pos);
      options?.onTileHover?.({
        pos,
        tile,
        ...(loc !== undefined ? { location: loc } : {}),
      });
    };

    onOut = () => {
      lastHoverKey = '';
      hoverReticle.visible = false;
      options?.onTileHover?.(null);
    };

    onTap = (event: FederatedPointerEvent) => {
      if (event.button !== 0) return;
      const pos = toGridPos(event.global.x, event.global.y);
      if (pos === null) return;
      options?.onTileClick?.(pos);
    };

    nextApp.stage.on('pointermove', onMove);
    nextApp.stage.on('pointerout', onOut);
    nextApp.stage.on('pointertap', onTap);

    let elapsedSec = 0;
    tickHandler = (ticker: Ticker) => {
      const dtSec = Math.min(ticker.deltaMS, 50) / 1000;
      elapsedSec += dtSec;

      for (const pulse of sirenPulses) {
        const wave = Math.sin(elapsedSec * 7.5 + pulse.phase);
        pulse.red.alpha = wave >= 0 ? 0.95 : 0.2;
        pulse.blue.alpha = wave < 0 ? 0.95 : 0.2;
      }

      const offerAlpha = 0.4 + Math.sin(elapsedSec * 4.2) * 0.35;
      for (const ring of offerPulses) {
        ring.alpha = offerAlpha;
      }

      for (const drop of drops) {
        drop.x += drop.speedX * dtSec;
        drop.y += drop.speedY * dtSec;
        if (drop.y > CANVAS_HEIGHT) {
          drop.y -= CANVAS_HEIGHT + 10;
          drop.x = (drop.x + CANVAS_WIDTH) % CANVAS_WIDTH;
        }
        if (drop.x < 0) {
          drop.x += CANVAS_WIDTH;
        }
        drop.sprite.position.set(Math.round(drop.x), Math.round(drop.y));
      }
    };

    nextApp.ticker.add(tickHandler);
  });

  return {
    update(snapshot: HudSnapshot, routePreview: RoutePreview | null): void {
      currentSnapshot = snapshot;
      currentPreview = routePreview;
      if (!destroyed && app !== null) {
        syncDynamicLayers();
      }
    },
    destroy(): void {
      if (destroyed) return;
      destroyed = true;

      void enqueuePixiLifecycle(async () => {
        await initPromise;
        if (app !== null) {
          if (tickHandler !== null) {
            app.ticker.remove(tickHandler);
            tickHandler = null;
          }
          if (onMove !== null) {
            app.stage.off('pointermove', onMove);
            onMove = null;
          }
          if (onOut !== null) {
            app.stage.off('pointerout', onOut);
            onOut = null;
          }
          if (onTap !== null) {
            app.stage.off('pointertap', onTap);
            onTap = null;
          }
          app.destroy(
            { removeView: true, releaseGlobalResources: true },
            { children: true },
          );
          app = null;
          previewLayer = null;
          actorsLayer = null;
          sirenPulses = [];
          offerPulses = [];
        }
        host.replaceChildren();
      });
    },
  };
}
