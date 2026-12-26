import type { NewspaperEdition } from '../../engine/newspaper.ts';

interface NewspaperModalProps {
  readonly edition: NewspaperEdition;
  readonly onClose: () => void;
}

export function NewspaperModal({ edition, onClose }: NewspaperModalProps) {
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="newspaper-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-noir-void/80 p-4"
    >
      <div className="w-full max-w-lg border-2 border-noir-brass bg-noir-ink shadow-[0_0_50px_rgba(0,0,0,0.95)]">
        <div className="border-b border-noir-brass bg-noir-void px-4 py-2 text-center font-dossier">
          <div className="text-[10px] tracking-[0.25em] text-noir-fog uppercase">
            {edition.masthead}
          </div>
          <h2
            id="newspaper-title"
            className="text-lg font-bold tracking-wider text-noir-ivory uppercase"
          >
            Die Morgenzeitung
          </h2>
        </div>

        <div className="space-y-3 p-4 font-dossier text-xs">
          <section className="border border-noir-slate bg-noir-indigo p-3">
            <div className="text-[10px] font-bold tracking-widest text-noir-fog uppercase">
              Rückblende
            </div>
            <h3 className="mt-0.5 text-sm font-bold text-noir-chalk">
              {edition.recapHeadline}
            </h3>
            <p className="mt-1 leading-relaxed text-noir-paper">
              {edition.recapBody}
            </p>
          </section>

          <section className="border border-noir-sodium bg-noir-void p-3">
            <div className="flex items-center justify-between gap-2 text-[10px] font-bold uppercase">
              <span className="tracking-widest text-noir-sodium">
                Heute aktiv (Tag {edition.day})
              </span>
              <span className="border border-noir-sodium px-1.5 py-0.5 text-noir-brass">
                {edition.todayEvent.effectLabel}
              </span>
            </div>
            <div className="mt-1 text-sm font-bold text-noir-ivory">
              {edition.todayEvent.headline}
            </div>
            <p className="mt-1 text-noir-paper">{edition.todayEvent.teaser}</p>
          </section>

          <section className="border border-noir-curb bg-noir-void/70 p-3">
            <div className="flex items-center justify-between gap-2 text-[10px] font-bold uppercase">
              <span className="tracking-widest text-noir-rain">
                Morgen angekündigt (Tag {edition.day + 1})
              </span>
              <span className="border border-noir-slate px-1.5 py-0.5 text-noir-rain">
                {edition.tomorrowEvent.effectLabel}
              </span>
            </div>
            <div className="mt-1 font-bold text-noir-paper">
              {edition.tomorrowEvent.headline}
            </div>
            <p className="mt-0.5 text-[11px] text-noir-fog">
              {edition.tomorrowEvent.teaser}
            </p>
          </section>

          <button
            type="button"
            onClick={onClose}
            className="w-full border border-noir-brass bg-noir-amber-deep px-3 py-2 text-xs font-bold tracking-wider text-noir-chalk uppercase hover:bg-noir-amber"
          >
            Zeitung falten & loslegen
          </button>
        </div>
      </div>
    </div>
  );
}
