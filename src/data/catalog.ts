import bankNightDropRaw from './opportunities/bank_night_drop.json' with { type: 'json' };
import bankVaultRaw from './opportunities/bank_vault.json' with { type: 'json' };
import kioskSafeRaw from './opportunities/kiosk_safe.json' with { type: 'json' };
import vipDogRaw from './opportunities/vip_dog.json' with { type: 'json' };
import { opportunitySchema, type GameVersion, type Opportunity } from './opportunity.schema.ts';

const VERSION_ORDER: Readonly<Record<GameVersion, number>> = {
  'v0.1': 1,
  'v0.2': 2,
  'v0.3': 3,
  'v0.4': 4,
  'v1.0': 5,
};

const RAW_OPPORTUNITIES: readonly unknown[] = [
  bankVaultRaw,
  kioskSafeRaw,
  bankNightDropRaw,
  vipDogRaw,
];

export const OPPORTUNITY_CATALOG: readonly Opportunity[] = RAW_OPPORTUNITIES.map((raw) =>
  opportunitySchema.parse(raw),
);

export function isVersionUnlocked(
  required: GameVersion | undefined,
  active: GameVersion,
): boolean {
  const minVer = required ?? 'v0.1';
  return VERSION_ORDER[minVer] <= VERSION_ORDER[active];
}
