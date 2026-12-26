import {
  Application,
  Container,
  Graphics,
  Rectangle,
  type FederatedPointerEvent,
  type Ticker,
} from 'pixi.js';
import type {
  MinigameContext,
  MinigameModule,
  MinigameResult,
} from '../../contracts/minigame.ts';
import { createRng } from '../../engine/rng.ts';
import {
  CHASE_COLS,
  CHASE_ROWS,
  createPoliceChaseState,
  stepPoliceChase,
  toPoliceChaseResult,
  type MoveDir,
  type PoliceChaseState,
} from './logic.ts';

const CANVAS_WIDTH = 480;
const CANVAS_HEIGHT = 270;
const TILE_SIZE = 16;
const MAZE_OFFSET_X = (CANVAS_WIDTH - CHASE_COLS * TILE_SIZE) / 2; // 40
const MAZE_OFFSET_Y = 26;
const RESULT_HOLD_SEC = 0.7;

// Exakte Teilmenge der verbindlichen 28-Farben-Noir-Palette (synchron zu src/ui/noirPalette.ts).
const PALETTE = {
  voidBlack: 0x090a0f,
  inkSlate: 0x12151f,
  nightIndigo: 0x1b2131,
  asphaltMid: 0x262e42,
  alleyStone: 0x1f2430,
  curbDark: 0x3e4659,
  slateMid: 0x525c73,
  rainMist: 0x9aa7bf,
  sodiumGlow: 0xe3a83b,
  brassLight: 0xf5d07a,
  hideoutGreen: 0x4f8f6b,
  sirenRed: 0xe0414f,
  policeDeep: 0x1c3e6e,
  sirenBlue: 0x4798e6,
  tealShadow: 0x1b4d52,
  moneyGreen: 0x70b878,
  chalkWhite: 0xf2efe6,
} as const;

interface CopSprite {
  readonly root: Container;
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

function keyToDir(code: string): Exclude<MoveDir, 'none'> | null {
  if (code === 'ArrowUp' || code === 'KeyW') return 'up';
  if (code === 'ArrowDown' || code === 'KeyS') return 'down';
  if (code === 'ArrowLeft' || code === 'KeyA') return 'left';
  if (code === 'ArrowRight' || code === 'KeyD') return 'right';
  return null;
}

function drawMazeBackdrop(layer: Container, state: PoliceChaseState): void {
  const rng = createRng(state.seed + 313);
  const g = new Graphics();

  g.rect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT).fill(PALETTE.voidBlack);

  // Rahmen um das 25×13 Hinterhof-Labyrinth
  g.rect(
    MAZE_OFFSET_X - 2,
    MAZE_OFFSET_Y - 2,
    CHASE_COLS * TILE_SIZE + 4,
    CHASE_ROWS * TILE_SIZE + 4,
  )
    .fill(PALETTE.inkSlate)
    .stroke({ width: 1, color: PALETTE.curbDark, alignment: 0 });

  for (let y = 0; y < state.rows; y += 1) {
    const row = state.walls[y];
    if (row === undefined) continue;
    for (let x = 0; x < state.cols; x += 1) {
      const px = MAZE_OFFSET_X + x * TILE_SIZE;
      const py = MAZE_OFFSET_Y + y * TILE_SIZE;

      if (row[x] === true) {
        g.rect(px, py, TILE_SIZE, TILE_SIZE).fill(PALETTE.nightIndigo);
        g.rect(px + 1, py + 1, TILE_SIZE - 2, TILE_SIZE - 2).fill(PALETTE.inkSlate);
        g.rect(px + 1, py + 1, TILE_SIZE - 2, 1).fill(PALETTE.curbDark);
        if (rng.next() < 0.25) {
          g.rect(px + 4 + rng.nextInt(0, 6), py + 5 + rng.nextInt(0, 5), 2, 2).fill(
            PALETTE.asphaltMid,
          );
        }
      } else {
        g.rect(px, py, TILE_SIZE, TILE_SIZE).fill(PALETTE.alleyStone);
        if (rng.next() < 0.35) {
          g.rect(px + 3 + rng.nextInt(0, 8), py + 3 + rng.nextInt(0, 8), 2, 2).fill(
            PALETTE.tealShadow,
          );
        }
      }
    }
  }

  // Zeitbalken-Rahmen unten
  g.rect(112, 244, 256, 12)
    .fill(PALETTE.voidBlack)
    .stroke({ width: 1, color: PALETTE.curbDark, alignment: 0 });

  layer.addChild(g);
}

function createExitMarker(state: PoliceChaseState): Graphics {
  const ex = MAZE_OFFSET_X + state.exitTile.x * TILE_SIZE;
  const ey = MAZE_OFFSET_Y + state.exitTile.y * TILE_SIZE;
  return new Graphics()
    .rect(ex + 1, ey + 1, TILE_SIZE - 2, TILE_SIZE - 2)
    .fill({ color: PALETTE.hideoutGreen, alpha: 0.45 })
    .stroke({ width: 1, color: PALETTE.moneyGreen, alignment: 1 })
    .rect(ex + 4, ey + 3, 8, 10)
    .fill(PALETTE.voidBlack)
    .rect(ex + 5, ey + 4, 6, 8)
    .fill(PALETTE.moneyGreen)
    .rect(ex + 7, ey + 6, 2, 4)
    .fill(PALETTE.chalkWhite);
}

function createPlayerSprite(): Container {
  const container = new Container();
  const body = new Graphics()
    .rect(-6, -6, 12, 12)
    .fill({ color: PALETTE.sodiumGlow, alpha: 0.25 })
    .rect(-4, -5, 8, 10)
    .fill(PALETTE.voidBlack)
    .rect(-3, -4, 6, 8)
    .fill(PALETTE.chalkWhite)
    .rect(-2, -3, 4, 2)
    .fill(PALETTE.voidBlack)
    .rect(-2, -1, 4, 4)
    .fill(PALETTE.sodiumGlow);
  container.addChild(body);
  return container;
}

function createCopSprite(phase: number): CopSprite {
  const root = new Container();
  const body = new Graphics()
    .rect(-6, -5, 12, 10)
    .fill(PALETTE.voidBlack)
    .rect(-5, -4, 10, 8)
    .fill(PALETTE.policeDeep)
    .rect(-4, -2, 8, 2)
    .fill(PALETTE.rainMist);

  const red = new Graphics()
    .rect(-5, -5, 4, 3)
    .fill(PALETTE.sirenRed)
    .rect(-8, -7, 8, 9)
    .fill({ color: PALETTE.sirenRed, alpha: 0.24 });
  const blue = new Graphics()
    .rect(1, -5, 4, 3)
    .fill(PALETTE.sirenBlue)
    .rect(0, -7, 8, 9)
    .fill({ color: PALETTE.sirenBlue, alpha: 0.24 });

  root.addChild(body, red, blue);
  return { root, red, blue, phase };
}

function createRainLayer(seed: number): { readonly layer: Container; readonly drops: RainDrop[] } {
  const rng = createRng(seed + 909);
  const layer = new Container();
  layer.eventMode = 'none';
  const drops: RainDrop[] = [];

  for (let i = 0; i < 36; i += 1) {
    const length = rng.nextInt(4, 8);
    const sprite = new Graphics()
      .moveTo(0, 0)
      .lineTo(-2, length)
      .stroke({ width: 1, color: PALETTE.rainMist, alpha: 0.16 });
    const x = rng.nextInt(0, CANVAS_WIDTH - 1);
    const y = rng.nextInt(0, CANVAS_HEIGHT - 1);
    sprite.position.set(x, y);
    layer.addChild(sprite);
    drops.push({
      sprite,
      x,
      y,
      speedY: 78 + rng.next() * 44,
      speedX: -20 - rng.next() * 10,
    });
  }

  return { layer, drops };
}

export function createPoliceChaseMinigame(): MinigameModule {
  let destroyed = false;
  let isInitializing = false;
  let app: Application | null = null;
  let initPromise: Promise<void> | null = null;
  let hostEl: HTMLElement | null = null;
  let tickHandler: ((ticker: Ticker) => void) | null = null;
  let keyDownHandler: ((event: KeyboardEvent) => void) | null = null;
  let keyUpHandler: ((event: KeyboardEvent) => void) | null = null;
  let blurHandler: (() => void) | null = null;
  let pointerDownHandler: ((event: FederatedPointerEvent) => void) | null = null;
  let pointerUpHandler: (() => void) | null = null;

  const cleanupApp = () => {
    if (keyDownHandler !== null) {
      window.removeEventListener('keydown', keyDownHandler);
      keyDownHandler = null;
    }
    if (keyUpHandler !== null) {
      window.removeEventListener('keyup', keyUpHandler);
      keyUpHandler = null;
    }
    if (blurHandler !== null) {
      window.removeEventListener('blur', blurHandler);
      blurHandler = null;
    }
    if (app !== null) {
      if (tickHandler !== null) {
        app.ticker.remove(tickHandler);
        tickHandler = null;
      }
      if (pointerDownHandler !== null) {
        app.stage.off('pointerdown', pointerDownHandler);
        pointerDownHandler = null;
      }
      if (pointerUpHandler !== null) {
        app.stage.off('pointerup', pointerUpHandler);
        app.stage.off('pointerupoutside', pointerUpHandler);
        app.stage.off('pointercancel', pointerUpHandler);
        pointerUpHandler = null;
      }
      app.destroy(
        { removeView: true, releaseGlobalResources: true },
        { children: true },
      );
      app = null;
    }
    if (hostEl !== null) {
      hostEl.replaceChildren();
      hostEl = null;
    }
  };

  return {
    id: 'police_chase',
    mount(
      host: HTMLElement,
      context: MinigameContext,
      onComplete: (result: MinigameResult) => void,
    ): Promise<void> {
      destroyed = false;
      isInitializing = true;
      hostEl = host;

      const task = (async () => {
        const nextApp = new Application();
        await nextApp.init({
          width: CANVAS_WIDTH,
          height: CANVAS_HEIGHT,
          background: PALETTE.voidBlack,
          antialias: false,
          resolution: 1,
          autoDensity: false,
          roundPixels: true,
        });

        if (destroyed) {
          nextApp.destroy(
            { removeView: true, releaseGlobalResources: true },
            { children: true },
          );
          return;
        }

        app = nextApp;
        nextApp.canvas.className = 'pixel-canvas';
        nextApp.canvas.setAttribute('aria-label', 'Polizeiflucht Labyrinth 480 mal 270');
        host.replaceChildren(nextApp.canvas);

        let state = createPoliceChaseState(context);
        let completedSent = false;
        let resultHoldSec = 0;
        let lastTimerColor = -1;
        let pointerDir: MoveDir = 'none';
        const pressedStack: Exclude<MoveDir, 'none'>[] = [];

        const world = new Container();
        world.eventMode = 'none';
        drawMazeBackdrop(world, state);

        const exitMarker = createExitMarker(state);
        const exitHalo = new Graphics()
          .rect(
            MAZE_OFFSET_X + state.exitTile.x * TILE_SIZE - 2,
            MAZE_OFFSET_Y + state.exitTile.y * TILE_SIZE - 2,
            TILE_SIZE + 4,
            TILE_SIZE + 4,
          )
          .stroke({ width: 1, color: PALETTE.brassLight, alignment: 0 });

        const playerSprite = createPlayerSprite();
        playerSprite.position.set(
          Math.round(MAZE_OFFSET_X + (state.playerPos.x + 0.5) * TILE_SIZE),
          Math.round(MAZE_OFFSET_Y + (state.playerPos.y + 0.5) * TILE_SIZE),
        );

        const copSprites: CopSprite[] = state.cops.map((cop) => {
          const sprite = createCopSprite(cop.phase);
          sprite.root.position.set(
            Math.round(MAZE_OFFSET_X + (cop.pos.x + 0.5) * TILE_SIZE),
            Math.round(MAZE_OFFSET_Y + (cop.pos.y + 0.5) * TILE_SIZE),
          );
          return sprite;
        });

        // Kleiner Richtungs-Wegweiser als Pixel-Kante an der oberen Leiste
        const topLeds = new Graphics();
        for (let i = 0; i < state.cops.length; i += 1) {
          topLeds
            .rect(MAZE_OFFSET_X + i * 12, 10, 8, 8)
            .fill(PALETTE.sirenRed)
            .stroke({ width: 1, color: PALETTE.chalkWhite, alignment: 1 });
        }
        topLeds
          .rect(CANVAS_WIDTH - MAZE_OFFSET_X - 18, 10, 18, 8)
          .fill(PALETTE.moneyGreen)
          .stroke({ width: 1, color: PALETTE.chalkWhite, alignment: 1 });

        const timerBar = new Graphics();
        const setTimerColor = (color: number) => {
          if (color === lastTimerColor) return;
          lastTimerColor = color;
          timerBar.clear().rect(0, 0, 252, 8).fill(color);
        };
        timerBar.position.set(114, 246);
        setTimerColor(PALETTE.hideoutGreen);

        const flashOverlay = new Graphics()
          .rect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT)
          .fill(PALETTE.chalkWhite);
        flashOverlay.alpha = 0;
        flashOverlay.eventMode = 'none';

        const statusBadge = new Graphics();
        statusBadge.visible = false;
        statusBadge.eventMode = 'none';

        const { layer: rainLayer, drops } = createRainLayer(state.seed);

        world.addChild(
          exitMarker,
          exitHalo,
          playerSprite,
          ...copSprites.map((c) => c.root),
          topLeds,
          timerBar,
          statusBadge,
        );

        nextApp.stage.eventMode = 'static';
        nextApp.stage.cursor = 'crosshair';
        nextApp.stage.hitArea = new Rectangle(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
        nextApp.stage.addChild(world, rainLayer, flashOverlay);

        const activeInputDir = (): MoveDir => {
          const lastKey = pressedStack[pressedStack.length - 1];
          return lastKey ?? pointerDir;
        };

        keyDownHandler = (event: KeyboardEvent) => {
          const dir = keyToDir(event.code);
          if (dir === null) return;
          event.preventDefault();
          if (event.repeat) return;
          if (!pressedStack.includes(dir)) {
            pressedStack.push(dir);
          }
        };

        keyUpHandler = (event: KeyboardEvent) => {
          const dir = keyToDir(event.code);
          if (dir === null) return;
          const idx = pressedStack.indexOf(dir);
          if (idx >= 0) {
            pressedStack.splice(idx, 1);
          }
        };

        blurHandler = () => {
          pressedStack.length = 0;
          pointerDir = 'none';
        };

        // Maus-/Touch-Fallback: Klick relativ zur Spielfigur wählt Richtung
        pointerDownHandler = (event: FederatedPointerEvent) => {
          if (event.button !== 0) return;
          const px = MAZE_OFFSET_X + (state.playerPos.x + 0.5) * TILE_SIZE;
          const py = MAZE_OFFSET_Y + (state.playerPos.y + 0.5) * TILE_SIZE;
          const dx = event.global.x - px;
          const dy = event.global.y - py;
          if (Math.hypot(dx, dy) < 6) return;
          if (Math.abs(dx) >= Math.abs(dy)) {
            pointerDir = dx >= 0 ? 'right' : 'left';
          } else {
            pointerDir = dy >= 0 ? 'down' : 'up';
          }
        };

        pointerUpHandler = () => {
          pointerDir = 'none';
        };

        window.addEventListener('keydown', keyDownHandler);
        window.addEventListener('keyup', keyUpHandler);
        window.addEventListener('blur', blurHandler);
        nextApp.stage.on('pointerdown', pointerDownHandler);
        nextApp.stage.on('pointerup', pointerUpHandler);
        nextApp.stage.on('pointerupoutside', pointerUpHandler);
        nextApp.stage.on('pointercancel', pointerUpHandler);

        const finishIfReady = () => {
          if (completedSent || destroyed) return;
          completedSent = true;
          onComplete(toPoliceChaseResult(state));
        };

        tickHandler = (ticker: Ticker) => {
          const dtSec = Math.min(ticker.deltaMS, 50) / 1000;
          const prevStatus = state.status;
          state = stepPoliceChase(state, activeInputDir(), dtSec);

          playerSprite.position.set(
            Math.round(MAZE_OFFSET_X + (state.playerPos.x + 0.5) * TILE_SIZE),
            Math.round(MAZE_OFFSET_Y + (state.playerPos.y + 0.5) * TILE_SIZE),
          );

          for (let i = 0; i < copSprites.length; i += 1) {
            const cop = state.cops[i];
            const sprite = copSprites[i];
            if (cop === undefined || sprite === undefined) continue;
            sprite.root.position.set(
              Math.round(MAZE_OFFSET_X + (cop.pos.x + 0.5) * TILE_SIZE),
              Math.round(MAZE_OFFSET_Y + (cop.pos.y + 0.5) * TILE_SIZE),
            );
            const wave = Math.sin(state.elapsedSec * 9.5 + sprite.phase);
            sprite.red.alpha = wave >= 0 ? 1.0 : 0.18;
            sprite.blue.alpha = wave < 0 ? 1.0 : 0.18;
          }

          exitHalo.alpha = 0.35 + Math.sin(state.elapsedSec * 6.0) * 0.45;

          const ratio = Math.max(0, Math.min(1, state.timeRemainingSec / state.durationSec));
          timerBar.scale.x = ratio;
          if (ratio > 0.5) {
            setTimerColor(PALETTE.hideoutGreen);
          } else if (ratio > 0.25) {
            setTimerColor(PALETTE.sodiumGlow);
          } else {
            setTimerColor(PALETTE.sirenRed);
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

          if (flashOverlay.alpha > 0) {
            flashOverlay.alpha = Math.max(0, flashOverlay.alpha - dtSec * 1.5);
          }

          if (prevStatus === 'playing' && state.status !== 'playing') {
            const borderColor =
              state.status === 'escaped' ? PALETTE.moneyGreen : PALETTE.sirenRed;
            flashOverlay.tint = borderColor;
            flashOverlay.alpha = 0.32;
            statusBadge.visible = true;
            statusBadge
              .clear()
              .rect(180, 118, 120, 28)
              .fill({ color: PALETTE.voidBlack, alpha: 0.92 })
              .stroke({ width: 2, color: borderColor, alignment: 1 })
              .rect(196, 128, 88, 8)
              .fill(borderColor);
          }

          if (state.status !== 'playing') {
            resultHoldSec += dtSec;
            if (resultHoldSec >= RESULT_HOLD_SEC) {
              finishIfReady();
            }
          }
        };

        nextApp.ticker.add(tickHandler);
      })().finally(() => {
        isInitializing = false;
        initPromise = null;
      });

      initPromise = task;
      return task;
    },
    destroy(): void {
      if (destroyed) return;
      destroyed = true;

      if (isInitializing && initPromise !== null) {
        const pending = initPromise;
        void pending.finally(() => {
          cleanupApp();
        });
      } else {
        cleanupApp();
      }
    },
  };
}
