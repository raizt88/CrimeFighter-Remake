/**
 * Verbindliche 28-Farben-Noir-Palette (synchron zu src/index.css @theme).
 * Verhindert Stilbruch/Mixels zwischen PixiJS-Canvas (480×270) und React-Noir-HUD.
 */
export const CANVAS_WIDTH = 480;
export const CANVAS_HEIGHT = 270;
export const TILE_SIZE = 16;
export const MAP_PIXEL_WIDTH = 18 * TILE_SIZE; // 288
export const MAP_PIXEL_HEIGHT = 14 * TILE_SIZE; // 224
export const MAP_OFFSET_X = (CANVAS_WIDTH - MAP_PIXEL_WIDTH) / 2; // 96
export const MAP_OFFSET_Y = (CANVAS_HEIGHT - MAP_PIXEL_HEIGHT) / 2; // 23

export const NOIR_HEX = {
  voidBlack: '#090a0f',
  inkSlate: '#12151f',
  nightIndigo: '#1b2131',
  asphaltMid: '#262e42',
  asphaltWet: '#333d57',
  alleyStone: '#1f2430',

  curbDark: '#3e4659',
  slateMid: '#525c73',
  fogGrey: '#738099',
  rainMist: '#9aa7bf',
  paperMuted: '#c7c0ae',
  paperIvory: '#e8e0cc',

  amberDeep: '#6e4414',
  amberWarm: '#b87624',
  sodiumGlow: '#e3a83b',
  brassLight: '#f5d07a',
  hideoutGreen: '#4f8f6b',

  crimsonDark: '#591a24',
  crimsonAlert: '#a82838',
  sirenRed: '#e0414f',
  policeDeep: '#1c3e6e',
  sirenBlue: '#4798e6',

  tealShadow: '#1b4d52',
  neonCyan: '#45b8b8',
  plumNeon: '#6e335c',
  moneyGreen: '#70b878',
  markedAmber: '#d98c3f',
  chalkWhite: '#f2efe6',
} as const;

export type NoirColorName = keyof typeof NOIR_HEX;

function hexToNumber(hex: string): number {
  return Number.parseInt(hex.slice(1), 16);
}

export const NOIR_INT: Readonly<Record<NoirColorName, number>> = {
  voidBlack: hexToNumber(NOIR_HEX.voidBlack),
  inkSlate: hexToNumber(NOIR_HEX.inkSlate),
  nightIndigo: hexToNumber(NOIR_HEX.nightIndigo),
  asphaltMid: hexToNumber(NOIR_HEX.asphaltMid),
  asphaltWet: hexToNumber(NOIR_HEX.asphaltWet),
  alleyStone: hexToNumber(NOIR_HEX.alleyStone),

  curbDark: hexToNumber(NOIR_HEX.curbDark),
  slateMid: hexToNumber(NOIR_HEX.slateMid),
  fogGrey: hexToNumber(NOIR_HEX.fogGrey),
  rainMist: hexToNumber(NOIR_HEX.rainMist),
  paperMuted: hexToNumber(NOIR_HEX.paperMuted),
  paperIvory: hexToNumber(NOIR_HEX.paperIvory),

  amberDeep: hexToNumber(NOIR_HEX.amberDeep),
  amberWarm: hexToNumber(NOIR_HEX.amberWarm),
  sodiumGlow: hexToNumber(NOIR_HEX.sodiumGlow),
  brassLight: hexToNumber(NOIR_HEX.brassLight),
  hideoutGreen: hexToNumber(NOIR_HEX.hideoutGreen),

  crimsonDark: hexToNumber(NOIR_HEX.crimsonDark),
  crimsonAlert: hexToNumber(NOIR_HEX.crimsonAlert),
  sirenRed: hexToNumber(NOIR_HEX.sirenRed),
  policeDeep: hexToNumber(NOIR_HEX.policeDeep),
  sirenBlue: hexToNumber(NOIR_HEX.sirenBlue),

  tealShadow: hexToNumber(NOIR_HEX.tealShadow),
  neonCyan: hexToNumber(NOIR_HEX.neonCyan),
  plumNeon: hexToNumber(NOIR_HEX.plumNeon),
  moneyGreen: hexToNumber(NOIR_HEX.moneyGreen),
  markedAmber: hexToNumber(NOIR_HEX.markedAmber),
  chalkWhite: hexToNumber(NOIR_HEX.chalkWhite),
};
