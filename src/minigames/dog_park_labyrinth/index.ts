import {
  Application,
  Container,
  Graphics,
  type Ticker,
} from 'pixi.js';
import type {
  MinigameContext,
  MinigameModule,
  MinigameResult,
} from '../../contracts/minigame.ts';
import { createRng } from '../../engine/rng.ts';
import {
  abortDogPark,
  createDogParkState,
  dropTreat,
  getGuardVisionTiles,
  PARK_COLS,
  PARK_ROWS,
  stepDogPark,
  toDogParkResult,
  type DogParkState,
  type ParkMoveDir,
} from './logic.ts';

const CANVAS_WIDTH = 480;
const CANVAS_HEIGHT = 270;
const TILE_SIZE = 16;
const MAZE_OFFSET_X = (CANVAS_WIDTH - PARK_COLS * TILE_SIZE) / 2; // 40
const MAZE_OFFSET_Y = 26;
const RESULT_HOLD_SEC = 0.7;

// Exakte Teilmenge der verbindlichen 28-Farben-Noir-Palette.
const PALETTE = {
  voidBlack: 0x090a0f,
  inkSlate: 0x12151f,
  nightIndigo: 0x1b2131,
  asphaltMid: 0x262e42,
  alleyStone: 0x1f2430,
  curbDark: 0x3e4659,
  sodiumGlow: 0xe3a83b,
  brassLight: 0xf5d07a,
  hideoutGreen: 0x4f8f6b,
  sirenRed: 0xe0414f,
  tealShadow: 0x1b4d52,
  moneyGreen: 0x70b878,
  markedAmber: 0xd98c3f,
  chalkWhite: 0xf2efe6,
  paperIvory: 0xe8e0cc,
} as const;

function keyToDir(code: string): Exclude<ParkMoveDir, 'none'> | null {
  if (code === 'ArrowUp' || code === 'KeyW') return 'up';
  if (code === 'ArrowDown' || code === 'KeyS') return 'down';
  if (code === 'ArrowLeft' || code === 'KeyA') return 'left';
  if (code === 'ArrowRight' || code === 'KeyD') return 'right';
  return null;
}

function drawParkBackdrop(layer: Container, state: DogParkState): void {
  const rng = createRng(state.seed + 509);
  const g = new Graphics();

  g.rect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT).fill(PALETTE.voidBlack);
  g.rect(
    MAZE_OFFSET_X - 2,
    MAZE_OFFSET_Y - 2,
    PARK_COLS * TILE_SIZE + 4,
    PARK_ROWS * TILE_SIZE + 4,
  )
    .fill(PALETTE.inkSlate)
    .stroke({ width: 1, color: PALETTE.hideoutGreen, alignment: 0 });

  for (let y = 0; y < state.rows; y += 1) {
    const row = state.hedges[y];
    if (row === undefined) continue;
    for (let x = 0; x < state.cols; x += 1) {
      const px = MAZE_OFFSET_X + x * TILE_SIZE;
      const py = MAZE_OFFSET_Y + y * TILE_SIZE;
      if (row[x] === true) {
        g.rect(px, py, TILE_SIZE, TILE_SIZE).fill(PALETTE.tealShadow);
        g.rect(px + 1, py + 1, TILE_SIZE - 2, TILE_SIZE - 2).fill(PALETTE.nightIndigo);
        g.rect(px + 2, py + 2, TILE_SIZE - 4, 3).fill(PALETTE.hideoutGreen);
        if (rng.next() < 0.35) {
          g.rect(px + 4 + rng.nextInt(0, 6), py + 7 + rng.nextInt(0, 4), 2, 2).fill(
            PALETTE.tealShadow,
          );
        }
      } else {
        g.rect(px, py, TILE_SIZE, TILE_SIZE).fill(PALETTE.alleyStone);
        if (rng.next() < 0.3) {
          g.rect(px + 3 + rng.nextInt(0, 8), py + 3 + rng.nextInt(0, 8), 2, 2).fill(
            PALETTE.asphaltMid,
          );
        }
      }
    }
  }

  // Zeitbalken-Rahmen + Leckerli-Rahmen unten
  g.rect(112, 244, 256, 12)
    .fill(PALETTE.inkSlate)
    .stroke({ width: 1, color: PALETTE.curbDark, alignment: 0 });

  layer.addChild(g);
}

export function createDogParkMinigame(): MinigameModule {
  let app: Application | null = null;
  let keyDownHandler: ((event: KeyboardEvent) => void) | null = null;
  let keyUpHandler: ((event: KeyboardEvent) => void) | null = null;
  let tickHandler: ((ticker: Ticker) => void) | null = null;
  let destroyed = false;
  let isInitializing = false;
  let initPromise: Promise<void> | null = null;

  const cleanupApp = (): void => {
    if (keyDownHandler !== null) {
      window.removeEventListener('keydown', keyDownHandler);
      keyDownHandler = null;
    }
    if (keyUpHandler !== null) {
      window.removeEventListener('keyup', keyUpHandler);
      keyUpHandler = null;
    }
    const currentApp = app;
    app = null;
    if (currentApp !== null) {
      if (tickHandler !== null) {
        currentApp.ticker.remove(tickHandler);
        tickHandler = null;
      }
      currentApp.canvas.remove();
      currentApp.destroy({ removeView: false }, { children: true });
    }
  };

  return {
    id: 'dog_park_labyrinth',
    mount(
      host: HTMLElement,
      context: MinigameContext,
      onComplete: (result: MinigameResult) => void,
    ): Promise<void> {
      destroyed = false;
      isInitializing = true;

      const task = (async (): Promise<void> => {
        const nextApp = new Application();
        await nextApp.init({
          width: CANVAS_WIDTH,
          height: CANVAS_HEIGHT,
          backgroundColor: PALETTE.voidBlack,
          antialias: false,
          roundPixels: true,
          resolution: 1,
          autoDensity: false,
        });

        if (destroyed) {
          nextApp.destroy({ removeView: false }, { children: true });
          return;
        }

        app = nextApp;
        nextApp.canvas.className = 'pixel-canvas';
        host.replaceChildren(nextApp.canvas);

        let state = createDogParkState(context);
        let resultSent = false;
        let resultHoldSec = 0;
        const pressedDirs: Exclude<ParkMoveDir, 'none'>[] = [];

        const finishIfReady = (): void => {
          if (resultSent || destroyed) return;
          resultSent = true;
          onComplete(toDogParkResult(state));
        };

        const backdropLayer = new Container();
        const dynamicLayer = new Container();
        const hudLayer = new Container();
        nextApp.stage.addChild(backdropLayer, dynamicLayer, hudLayer);
        drawParkBackdrop(backdropLayer, state);

        // Ausgangs-Tor
        const exitPx = MAZE_OFFSET_X + state.exitTile.x * TILE_SIZE;
        const exitPy = MAZE_OFFSET_Y + state.exitTile.y * TILE_SIZE;
        const exitHalo = new Graphics()
          .rect(exitPx + 1, exitPy + 1, TILE_SIZE - 2, TILE_SIZE - 2)
          .stroke({ width: 1, color: PALETTE.moneyGreen, alignment: 0 });
        backdropLayer.addChild(exitHalo);

        const coneLayer = new Graphics();
        const treatGraphic = new Graphics();
        const playerSprite = new Graphics()
          .rect(-4, -5, 8, 10)
          .fill(PALETTE.paperIvory)
          .rect(-3, -6, 6, 3)
          .fill(PALETTE.sodiumGlow)
          .rect(-2, -1, 4, 2)
          .fill(PALETTE.voidBlack);
        const poodleSprite = new Graphics()
          .rect(-4, -2, 8, 5)
          .fill(PALETTE.chalkWhite)
          .rect(-5, -5, 4, 4)
          .fill(PALETTE.chalkWhite)
          .rect(3, -3, 2, 2)
          .fill(PALETTE.brassLight)
          .rect(-4, -4, 1, 1)
          .fill(PALETTE.voidBlack);
        const guardSprites = state.guards.map(() =>
          new Graphics()
            .rect(-5, -5, 10, 10)
            .fill(PALETTE.nightIndigo)
            .rect(-4, -6, 8, 3)
            .fill(PALETTE.markedAmber)
            .rect(-2, -1, 4, 2)
            .fill(PALETTE.brassLight),
        );

        dynamicLayer.addChild(coneLayer, treatGraphic, poodleSprite, playerSprite, ...guardSprites);

        const timerBar = new Graphics()
          .rect(0, 0, 252, 8)
          .fill(PALETTE.hideoutGreen);
        timerBar.position.set(114, 246);

        const treatPips = new Graphics();
        const statusBadge = new Graphics();
        statusBadge.visible = false;
        const flashOverlay = new Graphics()
          .rect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT)
          .fill(PALETTE.chalkWhite);
        flashOverlay.alpha = 0;

        hudLayer.addChild(timerBar, treatPips, flashOverlay, statusBadge);

        keyDownHandler = (event: KeyboardEvent) => {
          if (event.code === 'Escape') {
            event.preventDefault();
            state = abortDogPark(state);
            finishIfReady();
            return;
          }
          if (event.code === 'Space') {
            event.preventDefault();
            state = dropTreat(state);
            return;
          }
          const dir = keyToDir(event.code);
          if (dir === null) return;
          event.preventDefault();
          if (!pressedDirs.includes(dir)) {
            pressedDirs.push(dir);
          }
        };

        keyUpHandler = (event: KeyboardEvent) => {
          const dir = keyToDir(event.code);
          if (dir === null) return;
          const idx = pressedDirs.indexOf(dir);
          if (idx >= 0) pressedDirs.splice(idx, 1);
        };

        window.addEventListener('keydown', keyDownHandler);
        window.addEventListener('keyup', keyUpHandler);

        let lastTimerColor: number = PALETTE.hideoutGreen;
        const setTimerColor = (color: number): void => {
          if (color === lastTimerColor) return;
          lastTimerColor = color;
          timerBar.clear().rect(0, 0, 252, 8).fill(color);
        };

        tickHandler = (ticker: Ticker) => {
          const dtSec = Math.min(ticker.deltaMS, 50) / 1000;
          const prevStatus = state.status;
          const activeDir: ParkMoveDir =
            pressedDirs[pressedDirs.length - 1] ?? 'none';
          state = stepDogPark(state, activeDir, dtSec);

          playerSprite.position.set(
            Math.round(MAZE_OFFSET_X + (state.playerPos.x + 0.5) * TILE_SIZE),
            Math.round(MAZE_OFFSET_Y + (state.playerPos.y + 0.5) * TILE_SIZE),
          );
          poodleSprite.position.set(
            Math.round(MAZE_OFFSET_X + (state.poodlePos.x + 0.5) * TILE_SIZE),
            Math.round(MAZE_OFFSET_Y + (state.poodlePos.y + 0.5) * TILE_SIZE),
          );

          coneLayer.clear();
          for (let i = 0; i < state.guards.length; i += 1) {
            const guard = state.guards[i];
            const sprite = guardSprites[i];
            if (guard === undefined || sprite === undefined) continue;
            sprite.position.set(
              Math.round(MAZE_OFFSET_X + (guard.pos.x + 0.5) * TILE_SIZE),
              Math.round(MAZE_OFFSET_Y + (guard.pos.y + 0.5) * TILE_SIZE),
            );
            const cone = getGuardVisionTiles(state.hedges, guard);
            for (const tile of cone) {
              const cx = MAZE_OFFSET_X + tile.x * TILE_SIZE;
              const cy = MAZE_OFFSET_Y + tile.y * TILE_SIZE;
              coneLayer
                .rect(cx + 1, cy + 1, TILE_SIZE - 2, TILE_SIZE - 2)
                .fill({ color: PALETTE.sodiumGlow, alpha: 0.28 });
            }
          }

          treatGraphic.clear();
          if (state.droppedTreat !== null) {
            const tx = MAZE_OFFSET_X + (state.droppedTreat.pos.x + 0.5) * TILE_SIZE;
            const ty = MAZE_OFFSET_Y + (state.droppedTreat.pos.y + 0.5) * TILE_SIZE;
            treatGraphic
              .rect(Math.round(tx - 4), Math.round(ty - 2), 8, 4)
              .fill(PALETTE.brassLight)
              .rect(Math.round(tx - 5), Math.round(ty - 3), 2, 6)
              .fill(PALETTE.sodiumGlow)
              .rect(Math.round(tx + 3), Math.round(ty - 3), 2, 6)
              .fill(PALETTE.sodiumGlow);
          }

          // Leckerli-Anzeige oben links
          treatPips.clear();
          for (let i = 0; i < state.treatsLeft; i += 1) {
            treatPips.rect(42 + i * 10, 10, 7, 5).fill(PALETTE.brassLight);
          }

          exitHalo.alpha = state.hasPoodle
            ? 0.5 + Math.sin(state.elapsedSec * 9.0) * 0.45
            : 0.22;

          const ratio = Math.max(0, Math.min(1, state.timeRemainingSec / state.durationSec));
          timerBar.scale.x = ratio;
          if (ratio > 0.5) setTimerColor(PALETTE.hideoutGreen);
          else if (ratio > 0.25) setTimerColor(PALETTE.sodiumGlow);
          else setTimerColor(PALETTE.sirenRed);

          if (flashOverlay.alpha > 0) {
            flashOverlay.alpha = Math.max(0, flashOverlay.alpha - dtSec * 1.5);
          }

          if (prevStatus === 'playing' && state.status !== 'playing') {
            const borderColor =
              state.status === 'success' ? PALETTE.moneyGreen : PALETTE.sirenRed;
            flashOverlay.tint = borderColor;
            flashOverlay.alpha = 0.3;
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
