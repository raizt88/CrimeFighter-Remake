import { useMemo, useState } from 'react';
import { NoirCanvas } from './components/NoirCanvas.tsx';
import {
  createInitialHudSnapshot,
  type HoveredTileInfo,
} from './gameSnapshot.ts';
import { CANVAS_HEIGHT, CANVAS_WIDTH, NOIR_HEX } from './noirPalette.ts';

const TILE_LABELS: Readonly<Record<HoveredTileInfo['tile'], string>> = {
  building: 'Häuserblock',
  main_road: 'Hauptstraße',
  alley: 'Hinterhof / Gasse',
  location: 'Einsatzort',
};

const LEGEND_ITEMS = [
  { label: 'Unterschlupf', color: NOIR_HEX.hideoutGreen },
  { label: 'Kneipe (Pub)', color: NOIR_HEX.plumNeon },
  { label: 'Waffenladen', color: NOIR_HEX.crimsonAlert },
  { label: 'Nacht-Kiosk', color: NOIR_HEX.neonCyan },
  { label: 'Zentralbank', color: NOIR_HEX.brassLight },
  { label: 'Streifenwagen / Kegel', color: NOIR_HEX.sirenRed },
] as const;

export function App() {
  const snapshot = useMemo(() => createInitialHudSnapshot(1993), []);
  const [hoveredTile, setHoveredTile] = useState<HoveredTileInfo | null>(null);
  const [canvasScale, setCanvasScale] = useState(2);

  const heatPercent = Math.min(100, Math.max(0, snapshot.heat));
  const apPercent = Math.round((snapshot.apRemaining / snapshot.apMax) * 100);

  return (
    <div className="flex h-screen w-screen flex-col bg-noir-void text-noir-ivory">
      {/* Obere Noir-Statusleiste */}
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-noir-curb bg-noir-ink px-4 py-2">
        <div className="flex items-center gap-3">
          <div className="border border-noir-amber bg-noir-void px-2 py-0.5 font-dossier text-xs font-bold tracking-widest text-noir-brass uppercase">
            CF-93
          </div>
          <div>
            <h1 className="text-sm font-bold tracking-wider text-noir-chalk uppercase">
              Crime Fighter Remake
            </h1>
            <p className="font-dossier text-[11px] text-noir-fog">
              Vertical Slice v0.1 · Seed {snapshot.seed}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-4 font-dossier text-xs">
          <div className="flex flex-col">
            <span className="text-[10px] text-noir-fog uppercase">Tag</span>
            <span className="font-bold text-noir-ivory">
              {snapshot.day} / {snapshot.maxDays}
            </span>
          </div>

          <div className="flex min-w-28 flex-col gap-1">
            <div className="flex items-center justify-between text-[10px] uppercase">
              <span className="text-noir-fog">AP</span>
              <span className="font-bold text-noir-hideout">
                {snapshot.apRemaining}/{snapshot.apMax}
              </span>
            </div>
            <div className="h-1.5 w-full bg-noir-void">
              <div
                className="h-full bg-noir-hideout"
                style={{ width: `${apPercent}%` }}
              />
            </div>
          </div>

          <div className="flex min-w-36 flex-col gap-1">
            <div className="flex items-center justify-between text-[10px] uppercase">
              <span className="text-noir-fog">Heat</span>
              <span className="font-bold text-noir-siren-red">
                {snapshot.heat}/100 · {snapshot.heatProfile.label}
              </span>
            </div>
            <div className="h-1.5 w-full bg-noir-void">
              <div
                className="h-full bg-noir-siren-red"
                style={{ width: `${heatPercent}%` }}
              />
            </div>
          </div>

          <div className="flex flex-col">
            <span className="text-[10px] text-noir-fog uppercase">Bargeld</span>
            <span className="font-bold text-noir-money">
              {snapshot.cash.toLocaleString('de-DE')} €
            </span>
          </div>

          <div className="flex flex-col">
            <span className="text-[10px] text-noir-fog uppercase">Markiert</span>
            <span className="font-bold text-noir-marked">
              {snapshot.markedCash.toLocaleString('de-DE')} €
            </span>
          </div>

          <div className="flex flex-col">
            <span className="text-[10px] text-noir-fog uppercase">Status</span>
            <span className="font-bold text-noir-sodium">{snapshot.status}</span>
          </div>

          <div className="border border-noir-slate bg-noir-void px-2 py-1 text-[10px] text-noir-rain">
            {CANVAS_WIDTH}×{CANVAS_HEIGHT} · {canvasScale}×
          </div>
        </div>
      </header>

      {/* Hauptbereich: ganzzahlig skalierte Pixel-Bühne + Noir-Dossier */}
      <main className="flex min-h-0 flex-1 overflow-hidden">
        <section className="flex min-w-0 flex-1 flex-col">
          <NoirCanvas
            snapshot={snapshot}
            onTileHover={setHoveredTile}
            onScaleChange={setCanvasScale}
          />
          <footer className="flex shrink-0 items-center justify-between border-t border-noir-curb bg-noir-ink px-4 py-1.5 font-dossier text-[11px] text-noir-paper">
            {hoveredTile !== null ? (
              <span>
                Feld ({hoveredTile.pos.x}, {hoveredTile.pos.y}) ·{' '}
                <span className="text-noir-brass">
                  {hoveredTile.location?.name ?? TILE_LABELS[hoveredTile.tile]}
                </span>
                {hoveredTile.location !== undefined
                  ? ` — ${hoveredTile.location.description}`
                  : ''}
              </span>
            ) : (
              <span className="text-noir-fog">
                Raster 18×14 · Maus über die Stadtkarte bewegen, um Felder zu prüfen.
              </span>
            )}
            <span className="text-noir-fog">
              Transport: {snapshot.transport === 'on_foot' ? 'Zu Fuß (1 Feld/AP)' : 'Sportwagen (2 Felder/AP)'}
            </span>
          </footer>
        </section>

        <aside className="flex w-72 shrink-0 flex-col gap-3 overflow-y-auto border-l border-noir-curb bg-noir-ink p-3">
          <div className="border border-noir-curb bg-noir-indigo p-2.5">
            <h2 className="mb-1.5 font-dossier text-[11px] font-bold tracking-wider text-noir-brass uppercase">
              Schwarzes Brett
            </h2>
            <p className="mb-2 text-[11px] text-noir-fog">
              Modus: {snapshot.boardMode === 'dynamic' ? 'Dynamische Stadt' : 'Freie Karte'} ·{' '}
              {snapshot.activeOffers.length} aktive Tipps
            </p>
            <ul className="space-y-2">
              {snapshot.activeOffers.map((offer) => {
                const topOutcome = offer.opportunity.outcomes[0];
                return (
                  <li
                    key={offer.opportunityId}
                    className="border border-noir-slate bg-noir-void p-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-xs font-semibold text-noir-ivory">
                        {offer.opportunity.title}
                      </span>
                      <span className="shrink-0 font-dossier text-[10px] text-noir-sodium">
                        bis T{offer.expiresOnDay}
                      </span>
                    </div>
                    <div className="mt-1 flex items-center justify-between font-dossier text-[10px] text-noir-paper">
                      <span>Ort: {offer.opportunity.location}</span>
                      {topOutcome !== undefined && (
                        <span
                          className={
                            topOutcome.isMarkedCash ? 'text-noir-marked' : 'text-noir-money'
                          }
                        >
                          {topOutcome.cash.toLocaleString('de-DE')} €
                          {topOutcome.isMarkedCash ? ' *' : ''}
                        </span>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>

          <div className="border border-noir-curb bg-noir-indigo p-2.5">
            <h2 className="mb-1.5 font-dossier text-[11px] font-bold tracking-wider text-noir-brass uppercase">
              Stadt-Legende
            </h2>
            <ul className="space-y-1.5 text-xs text-noir-paper">
              {LEGEND_ITEMS.map((item) => (
                <li key={item.label} className="flex items-center gap-2">
                  <span
                    className="inline-block h-2.5 w-2.5 shrink-0 border border-noir-void"
                    style={{ backgroundColor: item.color }}
                  />
                  <span>{item.label}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="mt-auto border border-noir-slate bg-noir-void p-2.5 font-dossier text-[11px] text-noir-fog">
            <div className="mb-1 text-noir-ivory">Nächster Ausbau</div>
            <p className="leading-relaxed">
              Klick-Routing, Polizei-Interrupts sowie die beiden v0.1-Minispiele
              (<span className="text-noir-paper">police_chase</span>,{' '}
              <span className="text-noir-paper">safe_crack</span>) werden im nächsten Schritt angedockt.
            </p>
          </div>
        </aside>
      </main>
    </div>
  );
}
