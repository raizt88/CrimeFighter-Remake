import type { CheckpointChoice, PoliceInterrupt } from '../../engine/police.ts';

interface PoliceInterruptModalProps {
  readonly interrupt: PoliceInterrupt;
  readonly heat: number;
  readonly cash: number;
  readonly fakePassDurability: number;
  readonly onChoose: (choice: CheckpointChoice) => void;
}

const CHOICE_META: Readonly<
  Record<CheckpointChoice, { readonly title: string; readonly fallbackDesc: string }>
> = {
  fake_pass: {
    title: 'Falscher Pass',
    fallbackDesc: 'Riskante Kontrolle — Haltbarkeit sinkt bei Nutzung.',
  },
  bribe: {
    title: 'Bestechen',
    fallbackDesc: 'Sofort weiter gegen sauberes Bargeld.',
  },
  flee: {
    title: 'Flucht',
    fallbackDesc: 'Ab durch den Hinterhof (+5 Heat; police_chase folgt).',
  },
};

export function PoliceInterruptModal({
  interrupt,
  heat,
  cash,
  fakePassDurability,
  onChoose,
}: PoliceInterruptModalProps) {
  const unitLabel =
    interrupt.unitKind === 'undercover'
      ? 'Enttarnte Zivilstreife'
      : 'Streifenwagen';
  const reasonLabel =
    interrupt.reason === 'intercept'
      ? 'Direkt auf der Straße abgefangen'
      : 'Im Sichtkegel kontrolliert';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="police-interrupt-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-noir-void/80 p-4"
    >
      <div className="w-full max-w-md border-2 border-noir-siren-red bg-noir-ink shadow-[0_0_50px_rgba(0,0,0,0.95)]">
        <div className="flex h-1.5 w-full">
          <div className="flex-1 bg-noir-siren-red" />
          <div className="flex-1 bg-noir-siren-blue" />
        </div>

        <div className="p-4">
          <div className="mb-1 font-dossier text-[11px] font-bold tracking-widest text-noir-siren-red uppercase">
            Polizeikontrolle · Feld ({interrupt.atPos.x}, {interrupt.atPos.y})
          </div>
          <h2
            id="police-interrupt-title"
            className="text-base font-bold text-noir-chalk"
          >
            {unitLabel} stoppt dich
          </h2>
          <p className="mt-1 text-xs text-noir-paper">{reasonLabel}.</p>

          <div className="mt-3 grid grid-cols-3 gap-2 border border-noir-slate bg-noir-void p-2 font-dossier text-[11px]">
            <div>
              <div className="text-[10px] text-noir-fog uppercase">Heat</div>
              <div className="font-bold text-noir-siren-red">{heat}/100</div>
            </div>
            <div>
              <div className="text-[10px] text-noir-fog uppercase">Bargeld</div>
              <div className="font-bold text-noir-money">
                {cash.toLocaleString('de-DE')} €
              </div>
            </div>
            <div>
              <div className="text-[10px] text-noir-fog uppercase">Pass</div>
              <div className="font-bold text-noir-brass">
                {fakePassDurability}× übrig
              </div>
            </div>
          </div>

          <div className="mt-4 space-y-2">
            {interrupt.options.map((opt) => {
              const meta = CHOICE_META[opt.choice];
              const badge =
                opt.choice === 'fake_pass' && opt.passSuccessChance !== undefined
                  ? `${Math.round(opt.passSuccessChance * 100)} %`
                  : opt.choice === 'bribe' && opt.bribeCost !== undefined
                    ? `${opt.bribeCost.toLocaleString('de-DE')} €`
                    : 'Sofort';

              return (
                <button
                  key={opt.choice}
                  type="button"
                  disabled={!opt.enabled}
                  onClick={() => onChoose(opt.choice)}
                  className={
                    opt.enabled
                      ? 'flex w-full items-center justify-between border border-noir-curb bg-noir-indigo px-3 py-2 text-left transition-colors hover:border-noir-brass hover:bg-noir-asphalt'
                      : 'flex w-full cursor-not-allowed items-center justify-between border border-noir-curb/40 bg-noir-void px-3 py-2 text-left opacity-55'
                  }
                >
                  <div>
                    <div className="text-xs font-bold text-noir-ivory">
                      {meta.title}
                    </div>
                    <div className="font-dossier text-[11px] text-noir-fog">
                      {opt.reason ?? meta.fallbackDesc}
                    </div>
                  </div>
                  <span
                    className={`ml-3 shrink-0 font-dossier text-xs font-bold ${
                      opt.choice === 'fake_pass'
                        ? 'text-noir-brass'
                        : opt.choice === 'bribe'
                          ? 'text-noir-money'
                          : 'text-noir-siren-red'
                    }`}
                  >
                    {badge}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
