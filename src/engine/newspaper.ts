import type { SeededRng } from './rng.ts';

export type NewspaperEventId =
  | 'bank_crackdown'
  | 'quiet_city'
  | 'dog_park_gala'
  | 'calm_press';

export interface NewspaperEvent {
  readonly id: NewspaperEventId;
  readonly headline: string;
  readonly teaser: string;
  readonly effectLabel: string;
  readonly bankHeatDelta: number;
  readonly bonusAp: number;
  readonly dogParkHeatDelta: number;
  readonly dogParkBonusCash: number;
  readonly extraNightlyHeatDecay: number;
}

export interface DailyReportLog {
  readonly coupTitle: string | null;
  readonly coupBusted: boolean;
  readonly raidTriggered: boolean;
  readonly retreatedToHideout: boolean;
  readonly barkingPenaltyApplied: boolean;
  readonly twistFlag: string | null;
}

export interface NewspaperEdition {
  readonly day: number;
  readonly masthead: string;
  readonly recapHeadline: string;
  readonly recapBody: string;
  readonly todayEvent: NewspaperEvent;
  readonly tomorrowEvent: NewspaperEvent;
}

export const EMPTY_DAILY_REPORT: DailyReportLog = {
  coupTitle: null,
  coupBusted: false,
  raidTriggered: false,
  barkingPenaltyApplied: false,
  retreatedToHideout: false,
  twistFlag: null,
};

export const NEWSPAPER_EVENTS: readonly NewspaperEvent[] = [
  {
    id: 'bank_crackdown',
    headline: 'Großrazzia rund um die Zentralbank',
    teaser:
      'Zwei zusätzliche Einsatzwagen parken mit kaltem Kaffee vor der Säulenhalle.',
    effectLabel: 'Bank-Coups heute: +8 Heat',
    bankHeatDelta: 8,
    bonusAp: 0,
    dogParkHeatDelta: 0,
    dogParkBonusCash: 0,
    extraNightlyHeatDecay: 0,
  },
  {
    id: 'quiet_city',
    headline: 'Streifen sparen Benzin in den Seitenstraßen',
    teaser:
      'Der Stadtrat streicht Nachtschicht-Überstunden — selten war das Viertel so schläfrig.',
    effectLabel: 'Heute: +4 Bonus-AP',
    bankHeatDelta: 0,
    bonusAp: 4,
    dogParkHeatDelta: 0,
    dogParkBonusCash: 0,
    extraNightlyHeatDecay: 0,
  },
  {
    id: 'dog_park_gala',
    headline: 'Frisier-Gala im Edel-Hundepark',
    teaser:
      'Gut betuchte Halter polieren ihre Show-Pudel — Security schaut nervös über den Zaun.',
    effectLabel: 'Hundepark: +500 € Beute, +6 Heat',
    bankHeatDelta: 0,
    bonusAp: 0,
    dogParkHeatDelta: 6,
    dogParkBonusCash: 500,
    extraNightlyHeatDecay: 0,
  },
  {
    id: 'calm_press',
    headline: 'Sommerloch im Rathaus: Presse langweilt sich',
    teaser:
      'Titelseiten drehen sich um schief geparkte Mofas — die Fahndungsabteilung atmet durch.',
    effectLabel: 'Tagesende: −4 Extra-Heat',
    bankHeatDelta: 0,
    bonusAp: 0,
    dogParkHeatDelta: 0,
    dogParkBonusCash: 0,
    extraNightlyHeatDecay: 4,
  },
];

function pickNextEvent(
  rng: SeededRng,
  avoidId?: NewspaperEventId,
): NewspaperEvent {
  const pool =
    avoidId !== undefined
      ? NEWSPAPER_EVENTS.filter((event) => event.id !== avoidId)
      : NEWSPAPER_EVENTS;
  const chosen = pool[rng.nextInt(0, pool.length - 1)] ?? NEWSPAPER_EVENTS[0];
  if (chosen === undefined) {
    throw new Error('NEWSPAPER_EVENTS cannot be empty.');
  }
  return chosen;
}

function buildRecap(
  day: number,
  report: DailyReportLog,
): { readonly headline: string; readonly body: string } {
  if (day <= 1) {
    return {
      headline: 'Neuer Schatten im Viertel',
      body: 'Dicke Luft über den Hinterhöfen. Plane deine Route sauber — markierte Scheine riecht die Kripo drei Blocks weit.',
    };
  }
  if (report.raidTriggered) {
    return {
      headline: 'Sirenenkonzert bis in den Morgengrauen',
      body: 'Eine Großrazzia fegte durchs Viertel. Ob du noch frei läufst, entscheidet sich in den Gassen.',
    };
  }
  if (report.twistFlag === 'police_chief_dog') {
    return {
      headline: 'Polizeichef tobt: Preis-Pudel verschwunden!',
      body: 'Im Präsidium wird nicht mehr gefrühstückt — doppeltes Lösegeld im Gespräch, aber die Hitze kocht.',
    };
  }
  if (report.coupTitle !== null && report.coupBusted) {
    return {
      headline: `Fehlalarm bei „${report.coupTitle}“`,
      body: 'Die Täter flohen ohne Beute, aber der Wachdienst hat eine sehr genaue Beschreibung der Jacke.',
    };
  }
  if (report.coupTitle !== null) {
    return {
      headline: `Einbruch bei „${report.coupTitle}“`,
      body: 'Aufbruchspuren, fehlende Scheine und ein ratloser Dienststellenleiter. Die Kripo sucht Zeugen.',
    };
  }
  if (report.barkingPenaltyApplied) {
    return {
      headline: 'Nachbarn melden mysteriöses Kläffen',
      body: 'Aus einem Hinterhof schallt ununterbrochener Pudel-Protest. Ein Bio-Steak hätte die Nerven geschont.',
    };
  }
  if (report.retreatedToHideout) {
    return {
      headline: 'Verdächtige Schatten im Hinterhof',
      body: 'Anwohner sahen jemanden bei Null-AP hastig durch die Gassen abtauchen. Der Streifendienst notiert es.',
    };
  }
  return {
    headline: 'Ruhige Nacht über der Stadt',
    body: 'Keine größeren Zwischenfälle gemeldet. Selbst der Nacht-Kiosk blieb ohne Blaulicht-Besuch.',
  };
}

export function createInitialNewspaper(rng: SeededRng): NewspaperEdition {
  const todayEvent = pickNextEvent(rng);
  const tomorrowEvent = pickNextEvent(rng, todayEvent.id);
  const recap = buildRecap(1, EMPTY_DAILY_REPORT);
  return {
    day: 1,
    masthead: 'NACHTBLATT · AUSGABE 01',
    recapHeadline: recap.headline,
    recapBody: recap.body,
    todayEvent,
    tomorrowEvent,
  };
}

export function advanceNewspaper(
  previous: NewspaperEdition,
  nextDay: number,
  report: DailyReportLog,
  rng: SeededRng,
): NewspaperEdition {
  const todayEvent = previous.tomorrowEvent;
  const tomorrowEvent = pickNextEvent(rng, todayEvent.id);
  const recap = buildRecap(nextDay, report);
  return {
    day: nextDay,
    masthead: `NACHTBLATT · AUSGABE ${String(nextDay).padStart(2, '0')}`,
    recapHeadline: recap.headline,
    recapBody: recap.body,
    todayEvent,
    tomorrowEvent,
  };
}
