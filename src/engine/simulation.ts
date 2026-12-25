import type { GameVersion, Opportunity } from '../data/opportunity.schema.ts';
import {
  applyHeatDelta,
  DAILY_AP_BASE,
  type TransportMode,
} from './balance.ts';
import {
  DEFAULT_CITY_GRID,
  samePos,
  type CityGrid,
  type LocationId,
} from './grid.ts';
import {
  createOpportunityBoard,
  advanceOpportunityDay,
  getActiveOpportunityDetails,
  markOpportunityCompleted,
  resolveOpportunityOutcome,
  type BoardMode,
  type OpportunityBoardState,
} from './opportunityManager.ts';
import { computeRoutePreview } from './pathfinding.ts';
import {
  endDay,
  resolveCheckpoint,
  resolveRaidOutcome,
  simulateMovement,
  spawnPoliceUnits,
  triggerCrimeAlert,
  type PatrolStepState,
} from './police.ts';
import { createRng } from './rng.ts';

export const RUN_SCHEMA_VERSION = 1;

export interface RunSimulationSummary {
  readonly schemaVersion: number;
  readonly seed: number;
  readonly daysSimulated: number;
  readonly finalDay: number;
  readonly finalCash: number;
  readonly finalMarkedCash: number;
  readonly finalHeat: number;
  readonly finalStatus: number;
  readonly coupsAttempted: number;
  readonly interruptsEncountered: number;
  readonly raidsTriggered: number;
  readonly nightRetreats: number;
}

function resolveLocation(
  grid: CityGrid,
  locationId: string,
): CityGrid['locations'][LocationId] | undefined {
  if (locationId === 'hideout') return grid.locations.hideout;
  if (locationId === 'pub') return grid.locations.pub;
  if (locationId === 'weapon_shop') return grid.locations.weapon_shop;
  if (locationId === 'bank') return grid.locations.bank;
  if (locationId === 'kiosk') return grid.locations.kiosk;
  return undefined;
}

function walkPathWithCheckpoints(
  grid: CityGrid,
  initialState: PatrolStepState,
  path: readonly { readonly x: number; readonly y: number }[],
  rng: ReturnType<typeof createRng>,
): {
  readonly state: PatrolStepState;
  readonly reachedEnd: boolean;
  readonly interrupts: number;
  readonly raids: number;
} {
  let patrolState = initialState;
  let pendingPath = path;
  let interrupts = 0;
  let raids = 0;

  while (pendingPath.length > 0) {
    const moveRes = simulateMovement(grid, patrolState, pendingPath, rng);
    patrolState = moveRes.state;
    pendingPath = moveRes.remainingPath;

    if (moveRes.status === 'interrupted' && moveRes.interrupt !== undefined) {
      interrupts += 1;
      const passOpt = moveRes.interrupt.options.find(
        (o) => o.choice === 'fake_pass' && o.enabled,
      );
      const bribeOpt = moveRes.interrupt.options.find(
        (o) => o.choice === 'bribe' && o.enabled,
      );
      const chosenOption = passOpt?.choice ?? bribeOpt?.choice ?? 'flee';

      const checkpointRes = resolveCheckpoint(
        patrolState,
        moveRes.interrupt,
        chosenOption,
        rng,
      );
      patrolState = checkpointRes.state;

      if (checkpointRes.outcome === 'launch_chase') {
        if (checkpointRes.raidTriggered) {
          raids += 1;
          patrolState = resolveRaidOutcome(grid, patrolState, rng.next() < 0.85, rng);
        } else {
          const chaseHeat = applyHeatDelta(patrolState.heat, 5);
          patrolState = { ...patrolState, heat: chaseHeat.heat };
          if (chaseHeat.raidTriggered) {
            raids += 1;
            patrolState = resolveRaidOutcome(grid, patrolState, rng.next() < 0.85, rng);
          }
        }
        return { state: patrolState, reachedEnd: false, interrupts, raids };
      }
      continue;
    }

    if (moveRes.status !== 'arrived') {
      return { state: patrolState, reachedEnd: false, interrupts, raids };
    }
  }

  return { state: patrolState, reachedEnd: true, interrupts, raids };
}

export function simulateHeadlessRun(
  seed: number,
  days: number,
  catalog: readonly Opportunity[],
  options?: {
    readonly grid?: CityGrid;
    readonly mode?: BoardMode;
    readonly activeVersion?: GameVersion;
    readonly transport?: TransportMode;
    readonly startingCash?: number;
  },
): RunSimulationSummary {
  const rng = createRng(seed);
  const grid = options?.grid ?? DEFAULT_CITY_GRID;
  const startingCash = options?.startingCash ?? 600;
  const transport = options?.transport ?? 'on_foot';

  let board: OpportunityBoardState = createOpportunityBoard(
    catalog,
    {
      mode: options?.mode ?? 'dynamic',
      activeVersion: options?.activeVersion ?? 'v0.1',
      startDay: 1,
    },
    rng,
  );

  let patrolState: PatrolStepState = {
    pos: grid.locations.hideout.pos,
    apRemaining: DAILY_AP_BASE,
    carStepBuffer: 0,
    heat: 0,
    transport,
    hasPoliceScanner: false,
    fakePassDurability: 2,
    cash: startingCash,
    policeUnits: spawnPoliceUnits(grid, 0, rng, {
      avoidPos: grid.locations.hideout.pos,
    }),
    crimeAlert: null,
  };

  let markedCash = 0;
  let status = 0;
  let coupsAttempted = 0;
  let interruptsEncountered = 0;
  let raidsTriggered = 0;
  let nightRetreats = 0;
  let currentDay = 1;

  for (let d = 0; d < days; d += 1) {
    let committedCrimeToday = false;
    const offers = getActiveOpportunityDetails(board, catalog);
    const chosenOffer = offers[0];

    if (chosenOffer !== undefined) {
      const targetLoc = resolveLocation(grid, chosenOffer.opportunity.location);

      if (targetLoc !== undefined) {
        const preview = computeRoutePreview(grid, patrolState.pos, targetLoc.pos, {
          transport: patrolState.transport,
          policeUnits: patrolState.policeUnits,
          heat: patrolState.heat,
          avoidVisibleDanger: true,
        });

        if (preview.reachable && preview.apCost <= patrolState.apRemaining) {
          const outbound = walkPathWithCheckpoints(grid, patrolState, preview.path, rng);
          patrolState = outbound.state;
          interruptsEncountered += outbound.interrupts;
          raidsTriggered += outbound.raids;

          if (outbound.reachedEnd && samePos(patrolState.pos, targetLoc.pos)) {
            coupsAttempted += 1;
            committedCrimeToday = true;
            const firstOutcome = chosenOffer.opportunity.outcomes[0];
            if (firstOutcome !== undefined) {
              const resolved = resolveOpportunityOutcome(
                chosenOffer.opportunity,
                firstOutcome.type,
                rng,
              );
              if (resolved.isMarkedCash) {
                markedCash += resolved.lootCash;
              } else {
                patrolState = {
                  ...patrolState,
                  cash: patrolState.cash + resolved.lootCash,
                };
              }
              status += resolved.statusDelta;
              const heatRes = applyHeatDelta(patrolState.heat, resolved.heatDelta);
              patrolState = triggerCrimeAlert(
                { ...patrolState, heat: heatRes.heat },
                targetLoc.pos,
              );
              board = markOpportunityCompleted(
                board,
                catalog,
                chosenOffer.opportunityId,
                rng,
              );

              if (heatRes.raidTriggered) {
                raidsTriggered += 1;
                patrolState = resolveRaidOutcome(grid, patrolState, rng.next() < 0.8, rng);
              } else {
                const returnPreview = computeRoutePreview(
                  grid,
                  patrolState.pos,
                  grid.locations.hideout.pos,
                  {
                    transport: patrolState.transport,
                    policeUnits: patrolState.policeUnits,
                    heat: patrolState.heat,
                    avoidVisibleDanger: true,
                  },
                );
                if (returnPreview.reachable) {
                  const inbound = walkPathWithCheckpoints(
                    grid,
                    patrolState,
                    returnPreview.path,
                    rng,
                  );
                  patrolState = inbound.state;
                  interruptsEncountered += inbound.interrupts;
                  raidsTriggered += inbound.raids;
                }
              }
            }
          }
        }
      }
    }

    const dayRes = endDay(grid, patrolState, currentDay, committedCrimeToday, rng);
    currentDay = dayRes.nextDay;
    patrolState = dayRes.state;
    if (dayRes.retreatedToHideout) {
      nightRetreats += 1;
    }
    if (dayRes.raidTriggered) {
      raidsTriggered += 1;
      patrolState = resolveRaidOutcome(grid, patrolState, rng.next() < 0.85, rng);
    }

    board = advanceOpportunityDay(board, catalog, currentDay, rng);
  }

  return {
    schemaVersion: RUN_SCHEMA_VERSION,
    seed,
    daysSimulated: days,
    finalDay: currentDay,
    finalCash: patrolState.cash,
    finalMarkedCash: markedCash,
    finalHeat: patrolState.heat,
    finalStatus: status,
    coupsAttempted,
    interruptsEncountered,
    raidsTriggered,
    nightRetreats,
  };
}
