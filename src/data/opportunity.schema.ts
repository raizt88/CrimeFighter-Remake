import { z } from 'zod';
import type { MinigameResult } from '../contracts/minigame.ts';

export const opportunityOutcomeSchema = z.object({
  type: z.string().min(1),
  cash: z.int().min(0),
  isMarkedCash: z.boolean(),
  heat: z.int().min(0).optional(),
  status: z.int().min(0).optional(),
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
  durationDays: z.int().min(1),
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
