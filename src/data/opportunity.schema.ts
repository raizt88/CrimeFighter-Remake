import { z } from 'zod';
import type { MinigameResult } from '../contracts/minigame.ts';

export const gameVersionSchema = z.enum(['v0.1', 'v0.2', 'v0.3', 'v0.4', 'v1.0']);
export type GameVersion = z.infer<typeof gameVersionSchema>;

export const opportunityOutcomeSchema = z.object({
  type: z.string().min(1),
  cash: z.int().min(0),
  isMarkedCash: z.boolean(),
  heat: z.int().optional(),
  status: z.int().optional(),
});

export const opportunityTwistSchema = z.object({
  id: z.string().min(1),
  chance: z.number().min(0).max(1),
});

export const opportunitySchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  location: z.string().min(1),
  minigameId: z.string().min(1),
  minVersion: gameVersionSchema.optional(),
  tier: z.int().min(1).max(3).optional(),
  durationDays: z.int().min(1),
  unlockCost: z.int().min(0).optional(),
  upkeepEffect: z.string().min(1).optional(),
  outcomes: z.array(opportunityOutcomeSchema).min(1),
  twist: opportunityTwistSchema.optional(),
});

export type Opportunity = z.infer<typeof opportunitySchema>;

export const minigameResultSchema: z.ZodType<MinigameResult> = z.object({
  outcome: z.enum(['success', 'partial', 'escaped', 'busted']),
  lootCash: z.number().min(0),
  isMarkedCash: z.boolean(),
  heatDelta: z.number(),
  statusDelta: z.int().optional(),
  injuries: z
    .array(
      z.object({
        memberId: z.string().min(1),
        severity: z.int().min(1),
      }),
    )
    .optional(),
  triggeredFlags: z.array(z.string().min(1)).optional(),
});
