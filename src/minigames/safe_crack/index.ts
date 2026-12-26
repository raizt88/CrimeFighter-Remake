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
import {
  abortSafeCrack,
  attemptSafeLock,
  createSafeCrackState,
  isNeedleInSweetSpot,
  stepSafeCrack,
  toSafeCrackResult,
  type SafeCrackState,
} from './logic.ts';

const CANVAS_WIDTH = 480;
const CANVAS_HEIGHT = 270;
const DIAL_CENTER_X = 240;
const DIAL_CENTER_Y = 128;
const DIAL_OUTER_RADIUS = 72;
const DIAL_RING_RADIUS = 58;
const RESULT_HOLD_SEC = 0.65;

// Exakte Teilmenge der verbindlichen 28-Farben-Noir-Palette (synchron zu src/ui/noirPalette.ts).
const PALETTE = {
  voidBlack: 0x090a0f,
  inkSlate: 0x12151f,
  nightIndigo: 0x1b2131,
  asphaltMid: 0x262e42,
  asphaltWet: 0x333d57,
  curbDark: 0x3e4659,
  slateMid: 0x525c73,
  fogGrey: 0x738099,
  rainMist: 0x9aa7bf,
  paperIvory: 0xe8e0cc,
  amberDeep: 0x6e4414,
  amberWarm: 0xb87624,
  sodiumGlow: 0xe3a83b,
  brassLight: 0xf5d07a,
  hideoutGreen: 0x4f8f6b,
  crimsonDark: 0x591a24,
  crimsonAlert: 0xa82838,
  sirenRed: 0xe0414f,
  tealShadow: 0x1b4d52,
  moneyGreen: 0x70b878,
  chalkWhite: 0xf2efe6,
} as const;

function drawVaultBackdrop(layer: Container): void {
  const g = new Graphics();

  g.rect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT).fill(PALETTE.voidBlack);

  // Tresorraum-Rückwand mit subtiler Vertäfelung
  g.rect(68, 22, 344, 210)
    .fill(PALETTE.inkSlate)
    .stroke({ width: 2, color: PALETTE.curbDark, alignment: 1 });
  g.rect(76, 30, 328, 194)
    .fill(PALETTE.nightIndigo)
    .stroke({ width: 1, color: PALETTE.slateMid, alignment: 1 });

  // Stahl-Scharniere links
  g.rect(62, 54, 14, 34).fill(PALETTE.asphaltWet).stroke({ width: 1, color: PALETTE.voidBlack, alignment: 1 });
  g.rect(62, 166, 14, 34).fill(PALETTE.asphaltWet).stroke({ width: 1, color: PALETTE.voidBlack, alignment: 1 });

  // Nieten an den Ecken der Tresortür
  const rivetPositions = [
    [86, 40], [394, 40], [86, 214], [394, 214],
    [86, 127], [394, 127],
  ] as const;
  for (const [rx, ry] of rivetPositions) {
    g.rect(rx - 2, ry - 2, 4, 4).fill(PALETTE.slateMid);
    g.rect(rx - 1, ry - 1, 2, 2).fill(PALETTE.rainMist);
  }

  // Äußeres Messing-Zifferblatt (statisch, keine Neu-Tesselation pro Frame)
  g.circle(DIAL_CENTER_X, DIAL_CENTER_Y, DIAL_OUTER_RADIUS + 8).fill(PALETTE.voidBlack);
  g.circle(DIAL_CENTER_X, DIAL_CENTER_Y, DIAL_OUTER_RADIUS)
    .fill(PALETTE.asphaltMid)
    .stroke({ width: 3, color: PALETTE.curbDark, alignment: 1 });
  g.circle(DIAL_CENTER_X, DIAL_CENTER_Y, DIAL_RING_RADIUS + 6)
    .fill(PALETTE.inkSlate)
    .stroke({ width: 1, color: PALETTE.slateMid, alignment: 1 });
  g.circle(DIAL_CENTER_X, DIAL_CENTER_Y, DIAL_RING_RADIUS - 10)
    .fill(PALETTE.nightIndigo)
    .stroke({ width: 1, color: PALETTE.curbDark, alignment: 1 });

  // 24 Skalenstriche im Pixel-Noir-Stil
  for (let i = 0; i < 24; i += 1) {
    const angle = (i / 24) * Math.PI * 2;
    const isMajor = i % 6 === 0;
    const inner = isMajor ? DIAL_RING_RADIUS + 8 : DIAL_RING_RADIUS + 11;
    const outer = DIAL_OUTER_RADIUS - 2;
    g.moveTo(
      Math.round(DIAL_CENTER_X + Math.cos(angle) * inner),
      Math.round(DIAL_CENTER_Y + Math.sin(angle) * inner),
    )
      .lineTo(
        Math.round(DIAL_CENTER_X + Math.cos(angle) * outer),
        Math.round(DIAL_CENTER_Y + Math.sin(angle) * outer),
      )
      .stroke({ width: isMajor ? 2 : 1, color: isMajor ? PALETTE.brassLight : PALETTE.fogGrey });
  }

  // Tresorgriff-Mittelkappe
  g.circle(DIAL_CENTER_X, DIAL_CENTER_Y, 16)
    .fill(PALETTE.asphaltWet)
    .stroke({ width: 2, color: PALETTE.amberWarm, alignment: 1 });
  g.circle(DIAL_CENTER_X, DIAL_CENTER_Y, 6).fill(PALETTE.brassLight);

  // Zeitbalken-Rahmen unten
  g.rect(112, 238, 256, 12)
    .fill(PALETTE.voidBlack)
    .stroke({ width: 1, color: PALETTE.curbDark, alignment: 0 });

  layer.addChild(g);
}

function redrawSweetSpot(g: Graphics, state: SafeCrackState): void {
  g.clear();
  const start = state.sweetSpotAngle - state.sweetSpotHalfWidth;
  const end = state.sweetSpotAngle + state.sweetSpotHalfWidth;
  const hot = isNeedleInSweetSpot(state);
  const color = hot ? PALETTE.moneyGreen : PALETTE.sodiumGlow;

  g.arc(0, 0, DIAL_RING_RADIUS - 2, start, end)
    .stroke({ width: 12, color: hot ? PALETTE.hideoutGreen : PALETTE.amberDeep, alpha: 0.75 });
  g.arc(0, 0, DIAL_RING_RADIUS - 2, start, end)
    .stroke({ width: 6, color, alpha: 0.95 });
  g.arc(0, 0, DIAL_RING_RADIUS + 4, start, end)
    .stroke({ width: 1, color: PALETTE.chalkWhite, alpha: 0.9 });
}

function redrawStatusLamps(
  pinsLayer: Container,
  strikesLayer: Container,
  state: SafeCrackState,
): void {
  pinsLayer.removeChildren().forEach((child) => child.destroy());
  strikesLayer.removeChildren().forEach((child) => child.destroy());

  // Riegel-Lampen links/oben zentriert
  const pinGap = 24;
  const totalWidth = (state.totalPins - 1) * pinGap;
  const startX = DIAL_CENTER_X - totalWidth / 2;

  for (let i = 0; i < state.totalPins; i += 1) {
    const unlocked = i < state.pinsCracked;
    const lamp = new Graphics()
      .rect(-8, -5, 16, 10)
      .fill(unlocked ? PALETTE.moneyGreen : PALETTE.asphaltMid)
      .stroke({
        width: 1,
        color: unlocked ? PALETTE.chalkWhite : PALETTE.slateMid,
        alignment: 1,
      });
    lamp.position.set(Math.round(startX + i * pinGap), 38);
    pinsLayer.addChild(lamp);
  }

  // Alarm-LEDs rechts
  for (let i = 0; i < state.maxStrikes; i += 1) {
    const lit = i < state.strikes;
    const led = new Graphics()
      .rect(-6, -6, 12, 12)
      .fill(lit ? PALETTE.sirenRed : PALETTE.crimsonDark)
      .stroke({
        width: 1,
        color: lit ? PALETTE.chalkWhite : PALETTE.crimsonAlert,
        alignment: 1,
      });
    led.position.set(368, 72 + i * 24);
    strikesLayer.addChild(led);
  }
}

export function createSafeCrackMinigame(): MinigameModule {
  let destroyed = false;
  let isInitializing = false;
  let app: Application | null = null;
  let initPromise: Promise<void> | null = null;
  let hostEl: HTMLElement | null = null;
  let tickHandler: ((ticker: Ticker) => void) | null = null;
  let keyHandler: ((event: KeyboardEvent) => void) | null = null;
  let tapHandler: ((event: FederatedPointerEvent) => void) | null = null;

  const cleanupApp = () => {
    if (keyHandler !== null) {
      window.removeEventListener('keydown', keyHandler);
      keyHandler = null;
    }
    if (app !== null) {
      if (tickHandler !== null) {
        app.ticker.remove(tickHandler);
        tickHandler = null;
      }
      if (tapHandler !== null) {
        app.stage.off('pointertap', tapHandler);
        tapHandler = null;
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
    id: 'safe_crack',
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
        nextApp.canvas.setAttribute('aria-label', 'Tresorknacken Minispiel 480 mal 270');
        host.replaceChildren(nextApp.canvas);

        let state = createSafeCrackState(context);
        let completedSent = false;
        let resultHoldSec = 0;
        let lastPinDrawn = -1;
        let lastStrikeDrawn = -1;
        let lastHotDrawn = false;
        let lastTimerColor = -1;

        const world = new Container();
        world.eventMode = 'none';
        drawVaultBackdrop(world);

        const sweetSpotG = new Graphics();
        sweetSpotG.position.set(DIAL_CENTER_X, DIAL_CENTER_Y);
        redrawSweetSpot(sweetSpotG, state);
        lastHotDrawn = isNeedleInSweetSpot(state);

        // Nadel als stabiler Container -> nur .rotation pro Frame!
        const needlePivot = new Container();
        needlePivot.position.set(DIAL_CENTER_X, DIAL_CENTER_Y);
        const needleBody = new Graphics()
          .rect(12, -2, DIAL_RING_RADIUS - 12, 4)
          .fill(PALETTE.chalkWhite)
          .rect(DIAL_RING_RADIUS - 10, -3, 12, 6)
          .fill(PALETTE.sirenRed)
          .rect(DIAL_RING_RADIUS - 6, -1, 6, 2)
          .fill(PALETTE.chalkWhite);
        needlePivot.addChild(needleBody);
        needlePivot.rotation = state.needleAngle;

        const pinsLayer = new Container();
        const strikesLayer = new Container();
        redrawStatusLamps(pinsLayer, strikesLayer, state);
        lastPinDrawn = state.pinsCracked;
        lastStrikeDrawn = state.strikes;

        // Timer-Balken -> nur .scale.x pro Frame, Farbe bei Schwellenwechsel
        const timerBar = new Graphics();
        const setTimerColor = (color: number) => {
          if (color === lastTimerColor) return;
          lastTimerColor = color;
          timerBar.clear().rect(0, 0, 252, 8).fill(color);
        };
        timerBar.position.set(114, 240);
        setTimerColor(PALETTE.hideoutGreen);

        const flashOverlay = new Graphics()
          .rect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT)
          .fill(PALETTE.chalkWhite);
        flashOverlay.alpha = 0;
        flashOverlay.eventMode = 'none';

        const statusBadge = new Graphics()
          .rect(168, 114, 144, 28)
          .fill(PALETTE.voidBlack)
          .stroke({ width: 2, color: PALETTE.moneyGreen, alignment: 1 });
        statusBadge.visible = false;
        statusBadge.eventMode = 'none';

        world.addChild(
          sweetSpotG,
          needlePivot,
          pinsLayer,
          strikesLayer,
          timerBar,
          statusBadge,
        );

        nextApp.stage.eventMode = 'static';
        nextApp.stage.cursor = 'pointer';
        nextApp.stage.hitArea = new Rectangle(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
        nextApp.stage.addChild(world, flashOverlay);

        const syncFeedbackVisuals = () => {
          if (state.pinsCracked !== lastPinDrawn || state.strikes !== lastStrikeDrawn) {
            redrawStatusLamps(pinsLayer, strikesLayer, state);
            redrawSweetSpot(sweetSpotG, state);
            lastPinDrawn = state.pinsCracked;
            lastStrikeDrawn = state.strikes;
            lastHotDrawn = isNeedleInSweetSpot(state);
          }

          if (state.status !== 'playing' && !statusBadge.visible) {
            statusBadge.visible = true;
            const borderColor =
              state.status === 'success'
                ? PALETTE.moneyGreen
                : state.status === 'partial'
                  ? PALETTE.sodiumGlow
                  : PALETTE.sirenRed;
            statusBadge
              .clear()
              .rect(180, 114, 120, 28)
              .fill({ color: PALETTE.voidBlack, alpha: 0.92 })
              .stroke({ width: 2, color: borderColor, alignment: 1 });
            // Einfacher Pixel-Indikatorbalken im Badge (ohne unscharfe Canvas-Fonts)
            statusBadge.rect(196, 124, 88, 8).fill(borderColor);
          }
        };

        const finishIfReady = () => {
          if (completedSent || destroyed) return;
          completedSent = true;
          const result = toSafeCrackResult(state);
          onComplete(result);
        };

        const triggerAttempt = () => {
          if (state.status !== 'playing') return;
          state = attemptSafeLock(state);
          flashOverlay.tint = state.lastFeedback === 'hit' ? PALETTE.moneyGreen : PALETTE.sirenRed;
          flashOverlay.alpha = state.lastFeedback === 'hit' ? 0.22 : 0.34;
          syncFeedbackVisuals();
        };

        const triggerAbort = () => {
          if (state.status !== 'playing') return;
          state = abortSafeCrack(state);
          finishIfReady();
        };

        tapHandler = (event: FederatedPointerEvent) => {
          if (event.button !== 0) return;
          triggerAttempt();
        };

        keyHandler = (event: KeyboardEvent) => {
          if (event.repeat) return;
          if (event.code === 'Space' || event.code === 'Enter') {
            event.preventDefault();
            triggerAttempt();
          } else if (event.code === 'Escape') {
            event.preventDefault();
            triggerAbort();
          }
        };

        nextApp.stage.on('pointertap', tapHandler);
        window.addEventListener('keydown', keyHandler);

        tickHandler = (ticker: Ticker) => {
          const dtSec = Math.min(ticker.deltaMS, 50) / 1000;
          state = stepSafeCrack(state, dtSec);
          needlePivot.rotation = state.needleAngle;

          const ratio = Math.max(0, Math.min(1, state.timeRemainingSec / state.durationSec));
          timerBar.scale.x = ratio;
          if (ratio > 0.55) {
            setTimerColor(PALETTE.hideoutGreen);
          } else if (ratio > 0.28) {
            setTimerColor(PALETTE.sodiumGlow);
          } else {
            setTimerColor(PALETTE.sirenRed);
          }

          const hotNow = isNeedleInSweetSpot(state);
          if (hotNow !== lastHotDrawn && state.status === 'playing') {
            lastHotDrawn = hotNow;
            redrawSweetSpot(sweetSpotG, state);
          }

          if (flashOverlay.alpha > 0) {
            flashOverlay.alpha = Math.max(0, flashOverlay.alpha - dtSec * 1.4);
          }

          if (state.lastFeedback === 'miss' && state.feedbackTimerSec > 0) {
            const amp = Math.round(state.feedbackTimerSec * 10);
            world.position.set(
              Math.round(Math.sin(ticker.lastTime * 0.11) * amp),
              Math.round(Math.cos(ticker.lastTime * 0.09) * amp * 0.5),
            );
          } else {
            world.position.set(0, 0);
          }

          if (state.status !== 'playing') {
            syncFeedbackVisuals();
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

export const safeCrackMinigame: MinigameModule = createSafeCrackMinigame();
