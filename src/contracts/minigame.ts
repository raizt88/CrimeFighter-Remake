/**
 * Verbindlicher Plugin-Vertrag für alle gekapselten Echtzeit-Minispiele.
 * Bewusst frei von PixiJS- und React-Imports, damit Engine und UI entkoppelt bleiben.
 */
export interface CrewMemberStats {
  strength: number;
  intelligence: number;
  brutality: number;
}

export interface MinigameContext {
  memberIds: readonly string[];
  stats: Readonly<Record<string, CrewMemberStats>>;
  itemIds: readonly string[];
  perkIds: readonly string[];
  heat: number;
  seed: number;
}

export type MinigameOutcome = 'success' | 'partial' | 'escaped' | 'busted';

export interface MinigameInjury {
  memberId: string;
  severity: number;
}

export interface MinigameResult {
  outcome: MinigameOutcome;
  lootCash: number;
  isMarkedCash: boolean;
  heatDelta: number;
  injuries?: MinigameInjury[];
  triggeredFlags?: string[];
}

export interface MinigameModule {
  readonly id: string;
  mount(
    host: HTMLElement,
    context: MinigameContext,
    onComplete: (result: MinigameResult) => void,
  ): void;
  /** Pflicht-Cleanup: alle Ticker, Listener, Container und Texturen freigeben. */
  destroy(): void;
}
