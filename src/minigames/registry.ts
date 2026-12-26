import type { MinigameModule } from '../contracts/minigame.ts';
import { createDogParkMinigame } from './dog_park_labyrinth/index.ts';
import { createPoliceChaseMinigame } from './police_chase/index.ts';
import { createSafeCrackMinigame } from './safe_crack/index.ts';

const MINIGAME_FACTORIES: Readonly<Record<string, () => MinigameModule>> = {
  safe_crack: createSafeCrackMinigame,
  police_chase: createPoliceChaseMinigame,
  dog_park_labyrinth: createDogParkMinigame,
};

export function createMinigameInstance(
  minigameId: string,
): MinigameModule | undefined {
  const factory = MINIGAME_FACTORIES[minigameId];
  return factory !== undefined ? factory() : undefined;
}

export function listRegisteredMinigames(): readonly string[] {
  return Object.keys(MINIGAME_FACTORIES);
}
