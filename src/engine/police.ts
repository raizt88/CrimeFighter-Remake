import {
  applyHeatDelta,
  clampHeat,
  computeNightlyHeatDecay,
  DAILY_AP_BASE,
  getBribeCost,
  getFakePassSuccessChance,
  getHeatProfile,
  getUndercoverRevealDistance,
  INSPECTION_COOLDOWN_STEPS,
  isTilePassable,
  NIGHT_RETREAT_HEAT_PENALTY,
  POST_COUP_ALERT_TICKS,
  RAID_BUSTED_HEAT,
  RAID_POST_ESCAPE_HEAT,
  RAID_TRIGGER_HEAT,
  type TransportMode,
} from './balance.ts';
import {
  getTile,
  manhattanDistance,
  samePos,
  type CityGrid,
  type GridPos,
} from './grid.ts';
import type { SeededRng } from './rng.ts';

export type Direction = 'N' | 'E' | 'S' | 'W';
export type PoliceKind = 'patrol' | 'undercover';

export interface PoliceUnit {
  readonly id: string;
  readonly kind: PoliceKind;
  readonly pos: GridPos;
  readonly dir: Direction;
  readonly cooldownSteps: number;
  readonly isRevealed: boolean;
}

export interface CrimeAlertState {
  readonly pos: GridPos;
  readonly ticksRemaining: number;
}

export interface PatrolStepState {
  readonly pos: GridPos;
  readonly apRemaining: number;
  readonly carStepBuffer: 0 | 1;
  readonly heat: number;
  readonly transport: TransportMode;
  readonly hasPoliceScanner: boolean;
  readonly fakePassDurability: number;
  readonly cash: number;
  readonly policeUnits: readonly PoliceUnit[];
  readonly crimeAlert: CrimeAlertState | null;
}

export type CheckpointChoice = 'fake_pass' | 'bribe' | 'flee';

export interface CheckpointOptionInfo {
  readonly choice: CheckpointChoice;
  readonly enabled: boolean;
  readonly reason?: string;
  readonly bribeCost?: number;
  readonly passSuccessChance?: number;
}

export interface PoliceInterrupt {
  readonly unitId: string;
  readonly unitKind: PoliceKind;
  readonly reason: 'intercept' | 'vision_cone';
  readonly atPos: GridPos;
  readonly options: readonly CheckpointOptionInfo[];
}

export interface MovementStepResult {
  readonly status: 'arrived' | 'interrupted' | 'out_of_ap' | 'blocked';
  readonly state: PatrolStepState;
  readonly traversedPath: readonly GridPos[];
  readonly remainingPath: readonly GridPos[];
  readonly interrupt?: PoliceInterrupt;
}

export interface CheckpointResolution {
  readonly outcome: 'cleared' | 'launch_chase';
  readonly state: PatrolStepState;
  readonly raidTriggered: boolean;
}

export interface DayTransitionResult {
  readonly nextDay: number;
  readonly retreatedToHideout: boolean;
  readonly raidTriggered: boolean;
  readonly state: PatrolStepState;
}

const DIRECTIONS: readonly Direction[] = ['N', 'E', 'S', 'W'];

const DIR_DELTA: Readonly<Record<Direction, GridPos>> = {
  N: { x: 0, y: -1 },
  E: { x: 1, y: 0 },
  S: { x: 0, y: 1 },
  W: { x: -1, y: 0 },
};

const OPPOSITE_DIR: Readonly<Record<Direction, Direction>> = {
  N: 'S',
  S: 'N',
  E: 'W',
  W: 'E',
};

function stepPos(pos: GridPos, dir: Direction): GridPos {
  const delta = DIR_DELTA[dir];
  return { x: pos.x + delta.x, y: pos.y + delta.y };
}

function getMainRoadNeighbors(
  grid: CityGrid,
  pos: GridPos,
): readonly { readonly dir: Direction; readonly pos: GridPos }[] {
  const neighbors: { readonly dir: Direction; readonly pos: GridPos }[] = [];
  for (const dir of DIRECTIONS) {
    const next = stepPos(pos, dir);
    if (getTile(grid, next) === 'main_road') {
      neighbors.push({ dir, pos: next });
    }
  }
  return neighbors;
}

function shuffleInPlace<T>(items: T[], rng: SeededRng): void {
  for (let i = items.length - 1; i > 0; i -= 1) {
    const j = rng.nextInt(0, i);
    const current = items[i];
    const swapWith = items[j];
    if (current !== undefined && swapWith !== undefined) {
      items[i] = swapWith;
      items[j] = current;
    }
  }
}

export function spawnPoliceUnits(
  grid: CityGrid,
  heat: number,
  rng: SeededRng,
  options?: {
    readonly avoidPos?: GridPos;
    readonly minSafeDistance?: number;
    readonly hasPoliceScanner?: boolean;
  },
): PoliceUnit[] {
  const profile = getHeatProfile(heat);
  const totalNeeded = profile.patrolCount + profile.undercoverCount;
  const avoidPos = options?.avoidPos ?? grid.locations.hideout.pos;
  const minDist = options?.minSafeDistance ?? 4;
  const hasScanner = options?.hasPoliceScanner ?? false;

  const preferredRoads: GridPos[] = [];
  const fallbackRoads: GridPos[] = [];

  for (let y = 0; y < grid.height; y += 1) {
    for (let x = 0; x < grid.width; x += 1) {
      const candidate = { x, y };
      if (getTile(grid, candidate) !== 'main_road') continue;
      if (manhattanDistance(candidate, avoidPos) >= minDist) {
        preferredRoads.push(candidate);
      } else if (!samePos(candidate, avoidPos)) {
        fallbackRoads.push(candidate);
      }
    }
  }

  shuffleInPlace(preferredRoads, rng);
  shuffleInPlace(fallbackRoads, rng);
  const spawnPool = [...preferredRoads, ...fallbackRoads];

  const units: PoliceUnit[] = [];
  for (let i = 0; i < totalNeeded; i += 1) {
    const spawnPos = spawnPool[i];
    if (spawnPos === undefined) break;

    const neighbors = getMainRoadNeighbors(grid, spawnPos);
    const initialDir =
      neighbors.length > 0
        ? (neighbors[rng.nextInt(0, neighbors.length - 1)]?.dir ?? 'E')
        : 'E';

    const kind: PoliceKind = i < profile.patrolCount ? 'patrol' : 'undercover';
    const revealDist = getUndercoverRevealDistance(heat, hasScanner);
    const dist = manhattanDistance(spawnPos, avoidPos);

    units.push({
      id: `${kind}_${i + 1}`,
      kind,
      pos: spawnPos,
      dir: initialDir,
      cooldownSteps: 0,
      isRevealed: kind === 'patrol' || dist <= revealDist,
    });
  }

  return units;
}

/**
 * Gerichteter Sichtkegel auf Hauptstraßen (ohne Streifenwagen-Sicht in Gassen/Gebäude).
 */
export function getVisionCone(
  grid: CityGrid,
  unit: PoliceUnit,
  heat: number,
): GridPos[] {
  const range = getHeatProfile(heat).visionRange;
  const cone: GridPos[] = [];
  let cursor = unit.pos;

  for (let dist = 1; dist <= range; dist += 1) {
    const next = stepPos(cursor, unit.dir);
    if (getTile(grid, next) !== 'main_road') {
      break;
    }
    cone.push(next);
    cursor = next;
  }

  return cone;
}

export function advancePoliceOneTick(
  grid: CityGrid,
  units: readonly PoliceUnit[],
  context: {
    readonly playerPos: GridPos;
    readonly heat: number;
    readonly hasPoliceScanner: boolean;
    readonly crimeAlert: CrimeAlertState | null;
  },
  rng: SeededRng,
): { readonly units: PoliceUnit[]; readonly crimeAlert: CrimeAlertState | null } {
  const revealDist = getUndercoverRevealDistance(
    context.heat,
    context.hasPoliceScanner,
  );
  const alertPos =
    context.crimeAlert !== null && context.crimeAlert.ticksRemaining > 0
      ? context.crimeAlert.pos
      : null;

  const updatedUnits = units.map((unit): PoliceUnit => {
    const neighbors = getMainRoadNeighbors(grid, unit.pos);
    let nextPos = unit.pos;
    let nextDir = unit.dir;

    if (neighbors.length > 0) {
      const nonReverse = neighbors.filter((n) => n.dir !== OPPOSITE_DIR[unit.dir]);
      const candidates = nonReverse.length > 0 ? nonReverse : neighbors;

      let chosen: { readonly dir: Direction; readonly pos: GridPos } | undefined;
      if (alertPos !== null && rng.next() < 0.75) {
        let bestDist = Number.POSITIVE_INFINITY;
        let bestChoices: { readonly dir: Direction; readonly pos: GridPos }[] = [];
        for (const cand of candidates) {
          const dist = manhattanDistance(cand.pos, alertPos);
          if (dist < bestDist) {
            bestDist = dist;
            bestChoices = [cand];
          } else if (dist === bestDist) {
            bestChoices.push(cand);
          }
        }
        chosen = bestChoices[rng.nextInt(0, bestChoices.length - 1)];
      } else {
        const straight = candidates.find((c) => c.dir === unit.dir);
        if (straight !== undefined && (candidates.length === 1 || rng.next() < 0.6)) {
          chosen = straight;
        } else {
          chosen = candidates[rng.nextInt(0, candidates.length - 1)];
        }
      }

      if (chosen !== undefined) {
        nextPos = chosen.pos;
        nextDir = chosen.dir;
      }
    }

    const nextCooldown = unit.cooldownSteps > 0 ? unit.cooldownSteps - 1 : 0;
    const playerDist = manhattanDistance(nextPos, context.playerPos);
    const revealed =
      unit.kind === 'patrol' || unit.isRevealed || playerDist <= revealDist;

    return {
      ...unit,
      pos: nextPos,
      dir: nextDir,
      cooldownSteps: nextCooldown,
      isRevealed: revealed,
    };
  });

  const nextAlert: CrimeAlertState | null =
    context.crimeAlert !== null && context.crimeAlert.ticksRemaining > 1
      ? {
          pos: context.crimeAlert.pos,
          ticksRemaining: context.crimeAlert.ticksRemaining - 1,
        }
      : null;

  return { units: updatedUnits, crimeAlert: nextAlert };
}

export function buildCheckpointOptions(state: PatrolStepState, isUndercover: boolean): CheckpointOptionInfo[] {
  const passChance = getFakePassSuccessChance(state.heat, state.fakePassDurability);
  const bribeCost = getBribeCost(state.heat, isUndercover);
  const passReason =
    state.fakePassDurability <= 0
      ? 'Kein gültiger falscher Pass.'
      : passChance <= 0
        ? 'Ab Heat 60 kennen die Streifen dein Gesicht.'
        : undefined;

  return [
    {
      choice: 'fake_pass',
      enabled: passChance > 0,
      passSuccessChance: passChance,
      ...(passReason !== undefined ? { reason: passReason } : {}),
    },
    {
      choice: 'bribe',
      enabled: state.cash >= bribeCost,
      bribeCost,
      ...(state.cash < bribeCost
        ? { reason: `Zu wenig Bargeld (${bribeCost} € nötig).` }
        : {}),
    },
    {
      choice: 'flee',
      enabled: true,
    },
  ];
}

function checkUnitInterruptAtPos(
  grid: CityGrid,
  state: PatrolStepState,
  rng: SeededRng,
): { readonly interrupt?: PoliceInterrupt; readonly units: readonly PoliceUnit[] } {
  if (getTile(grid, state.pos) !== 'main_road') {
    return { units: state.policeUnits };
  }

  const profile = getHeatProfile(state.heat);

  for (let i = 0; i < state.policeUnits.length; i += 1) {
    const unit = state.policeUnits[i];
    if (unit === undefined || unit.cooldownSteps > 0) continue;

    let reason: 'intercept' | 'vision_cone' | null = null;
    if (samePos(unit.pos, state.pos)) {
      reason = 'intercept';
    } else {
      const cone = getVisionCone(grid, unit, state.heat);
      if (cone.some((tile) => samePos(tile, state.pos))) {
        if (rng.next() < profile.checkChance) {
          reason = 'vision_cone';
        }
      }
    }

    if (reason !== null) {
      const updatedUnits = state.policeUnits.map((u, idx) =>
        idx === i ? { ...u, isRevealed: true } : u,
      );
      return {
        units: updatedUnits,
        interrupt: {
          unitId: unit.id,
          unitKind: unit.kind,
          reason,
          atPos: state.pos,
          options: buildCheckpointOptions(state, unit.kind === 'undercover'),
        },
      };
    }
  }

  return { units: state.policeUnits };
}

/**
 * Simuliert die Klick-Route Schritt für Schritt inkl. Polizei-Ticks und sofortigem Interrupt.
 */
export function simulateMovement(
  grid: CityGrid,
  initialState: PatrolStepState,
  path: readonly GridPos[],
  rng: SeededRng,
): MovementStepResult {
  let current = initialState;
  const traversed: GridPos[] = [];

  for (let i = 0; i < path.length; i += 1) {
    const nextPos = path[i];
    if (nextPos === undefined) continue;

    const tile = getTile(grid, nextPos);
    if (
      tile === undefined ||
      !isTilePassable(current.transport, tile) ||
      manhattanDistance(current.pos, nextPos) !== 1
    ) {
      return {
        status: 'blocked',
        state: current,
        traversedPath: traversed,
        remainingPath: path.slice(i),
      };
    }

    const needsNewAp =
      current.transport === 'on_foot' || current.carStepBuffer === 0;
    if (needsNewAp && current.apRemaining < 1) {
      return {
        status: 'out_of_ap',
        state: current,
        traversedPath: traversed,
        remainingPath: path.slice(i),
      };
    }

    const nextAp = needsNewAp ? current.apRemaining - 1 : current.apRemaining;
    const nextBuffer: 0 | 1 =
      current.transport === 'sports_car' && current.carStepBuffer === 0 ? 1 : 0;

    current = {
      ...current,
      pos: nextPos,
      apRemaining: nextAp,
      carStepBuffer: nextBuffer,
    };
    traversed.push(nextPos);

    // 1) Sofortiger Check beim Betreten des Feldes
    const entryCheck = checkUnitInterruptAtPos(grid, current, rng);
    current = { ...current, policeUnits: entryCheck.units };
    if (entryCheck.interrupt !== undefined) {
      return {
        status: 'interrupted',
        state: current,
        traversedPath: traversed,
        remainingPath: path.slice(i + 1),
        interrupt: entryCheck.interrupt,
      };
    }

    // 2) Polizei zieht 1 Feld pro AP-Tick (zu Fuß jeder Schritt, Auto jeder 2. Schritt)
    const shouldAdvancePolice =
      current.transport === 'on_foot' || current.carStepBuffer === 0;
    if (shouldAdvancePolice) {
      const ticked = advancePoliceOneTick(
        grid,
        current.policeUnits,
        {
          playerPos: current.pos,
          heat: current.heat,
          hasPoliceScanner: current.hasPoliceScanner,
          crimeAlert: current.crimeAlert,
        },
        rng,
      );
      current = {
        ...current,
        policeUnits: ticked.units,
        crimeAlert: ticked.crimeAlert,
      };

      const postTickCheck = checkUnitInterruptAtPos(grid, current, rng);
      current = { ...current, policeUnits: postTickCheck.units };
      if (postTickCheck.interrupt !== undefined) {
        return {
          status: 'interrupted',
          state: current,
          traversedPath: traversed,
          remainingPath: path.slice(i + 1),
          interrupt: postTickCheck.interrupt,
        };
      }
    }
  }

  return {
    status: 'arrived',
    state: current,
    traversedPath: traversed,
    remainingPath: [],
  };
}

export function resolveCheckpoint(
  state: PatrolStepState,
  interrupt: PoliceInterrupt,
  choice: CheckpointChoice,
  rng: SeededRng,
): CheckpointResolution {
  const withCooldown = (units: readonly PoliceUnit[]): PoliceUnit[] =>
    units.map((u) =>
      u.id === interrupt.unitId
        ? { ...u, cooldownSteps: INSPECTION_COOLDOWN_STEPS, isRevealed: true }
        : u,
    );

  if (choice === 'fake_pass') {
    const chance = getFakePassSuccessChance(state.heat, state.fakePassDurability);
    const nextDurability = Math.max(0, state.fakePassDurability - 1);

    if (chance > 0 && rng.next() < chance) {
      return {
        outcome: 'cleared',
        raidTriggered: false,
        state: {
          ...state,
          fakePassDurability: nextDurability,
          policeUnits: withCooldown(state.policeUnits),
        },
      };
    }

    const heatRes = applyHeatDelta(state.heat, 5);
    return {
      outcome: 'launch_chase',
      raidTriggered: heatRes.raidTriggered,
      state: {
        ...state,
        fakePassDurability: nextDurability,
        heat: heatRes.heat,
        policeUnits: withCooldown(state.policeUnits),
      },
    };
  }

  if (choice === 'bribe') {
    const cost = getBribeCost(state.heat, interrupt.unitKind === 'undercover');
    if (state.cash < cost) {
      throw new Error(`Insufficient cash (${state.cash}) for bribe (${cost}).`);
    }
    return {
      outcome: 'cleared',
      raidTriggered: false,
      state: {
        ...state,
        cash: state.cash - cost,
        policeUnits: withCooldown(state.policeUnits),
      },
    };
  }

  return {
    outcome: 'launch_chase',
    raidTriggered: state.heat >= RAID_TRIGGER_HEAT,
    state: {
      ...state,
      policeUnits: withCooldown(state.policeUnits),
    },
  };
}

export function triggerCrimeAlert(
  state: PatrolStepState,
  crimePos: GridPos,
): PatrolStepState {
  return {
    ...state,
    crimeAlert: {
      pos: crimePos,
      ticksRemaining: POST_COUP_ALERT_TICKS,
    },
  };
}

export function resolveRaidOutcome(
  grid: CityGrid,
  state: PatrolStepState,
  escaped: boolean,
  rng: SeededRng,
): PatrolStepState {
  const hideoutPos = grid.locations.hideout.pos;
  const nextHeat = escaped ? RAID_POST_ESCAPE_HEAT : RAID_BUSTED_HEAT;
  const freshUnits = spawnPoliceUnits(grid, nextHeat, rng, {
    avoidPos: hideoutPos,
    hasPoliceScanner: state.hasPoliceScanner,
  });

  return {
    ...state,
    pos: hideoutPos,
    heat: nextHeat,
    carStepBuffer: 0,
    crimeAlert: null,
    policeUnits: freshUnits,
  };
}

export function endDay(
  grid: CityGrid,
  state: PatrolStepState,
  currentDay: number,
  committedCrimeToday: boolean,
  rng: SeededRng,
): DayTransitionResult {
  const hideoutPos = grid.locations.hideout.pos;
  const retreated = !samePos(state.pos, hideoutPos);

  const afterRetreat = retreated
    ? applyHeatDelta(state.heat, NIGHT_RETREAT_HEAT_PENALTY)
    : { heat: clampHeat(state.heat), raidTriggered: state.heat >= RAID_TRIGGER_HEAT };

  if (afterRetreat.raidTriggered) {
    return {
      nextDay: currentDay + 1,
      retreatedToHideout: retreated,
      raidTriggered: true,
      state: {
        ...state,
        pos: hideoutPos,
        apRemaining: DAILY_AP_BASE,
        carStepBuffer: 0,
        heat: RAID_TRIGGER_HEAT,
        crimeAlert: null,
      },
    };
  }

  const nextHeat = computeNightlyHeatDecay(afterRetreat.heat, committedCrimeToday);
  const nextUnits = spawnPoliceUnits(grid, nextHeat, rng, {
    avoidPos: hideoutPos,
    hasPoliceScanner: state.hasPoliceScanner,
  });

  return {
    nextDay: currentDay + 1,
    retreatedToHideout: retreated,
    raidTriggered: false,
    state: {
      ...state,
      pos: hideoutPos,
      apRemaining: DAILY_AP_BASE,
      carStepBuffer: 0,
      heat: nextHeat,
      crimeAlert: null,
      policeUnits: nextUnits,
    },
  };
}
