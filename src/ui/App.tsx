import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BIO_STEAK_COST,
  computeLaunderedPayout,
  computeMarkedCashSpendHeat,
  DUDS_DAVE_LAUNDER_CUT,
  FAKE_PASS_MAX_DURABILITY,
  getFakePassPurchaseCost,
  POLICE_SCANNER_COST,
  TREAT_POUCH_COST,
} from '../engine/balance.ts';
import {
  advanceSessionMovementStep,
  applySessionMinigameResult,
  buyBioSteakAtShop,
  buyCustomTipAtPub,
  buyFakePassAtDudsDave,
  buyPoliceScannerAtShop,
  buyTreatPouchAtShop,
  cancelSessionRoute,
  createGameSession,
  endSessionDay,
  feedVipDog,
  fenceVipDogAtPub,
  getAvailableCustomTips,
  getOffersAtPos,
  launderMarkedCashAtDudsDave,
  previewSessionRoute,
  resolveSessionCheckpoint,
  resolveVipDogRansom,
  startSessionOpportunity,
  startSessionRoute,
  toggleSessionBoardMode,
} from '../engine/gameSession.ts';
import { getTipCost } from '../engine/opportunityManager.ts';
import { resolveLocationById, samePos, type GridPos } from '../engine/grid.ts';
import { MinigameHost } from './components/MinigameHost.tsx';
import { NewspaperModal } from './components/NewspaperModal.tsx';
import { NoirCanvas } from './components/NoirCanvas.tsx';
import { PoliceInterruptModal } from './components/PoliceInterruptModal.tsx';
import {
  snapshotFromSession,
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
  { label: 'Edel-Hundepark', color: NOIR_HEX.moneyGreen },
  { label: 'Duds-Dave (Fälscher)', color: NOIR_HEX.markedAmber },
  { label: 'Streife / Sichtkegel', color: NOIR_HEX.sirenRed },
  { label: 'Zivilstreife (?)', color: NOIR_HEX.markedAmber },
] as const;

const STEP_INTERVAL_MS = 140;

export function App() {
  const [session, setSession] = useState(() => createGameSession(1993));
  const [hoveredTile, setHoveredTile] = useState<HoveredTileInfo | null>(null);
  const [hoveredOfferLocationPos, setHoveredOfferLocationPos] = useState<GridPos | null>(null);
  const [avoidVisibleDanger, setAvoidVisibleDanger] = useState(true);
  const [canvasScale, setCanvasScale] = useState(2);
  const [dismissedNewspaperKey, setDismissedNewspaperKey] = useState<string | null>(null);

  const snapshot = useMemo(() => snapshotFromSession(session), [session]);
  const offersHere = useMemo(
    () => getOffersAtPos(session, session.patrol.pos),
    [session],
  );
  const isAtHideout = samePos(
    session.patrol.pos,
    session.grid.locations.hideout.pos,
  );
  const isAtDudsDave = samePos(
    session.patrol.pos,
    session.grid.locations.duds_dave.pos,
  );
  const isAtPub = samePos(
    session.patrol.pos,
    session.grid.locations.pub.pos,
  );
  const isAtWeaponShop = samePos(
    session.patrol.pos,
    session.grid.locations.weapon_shop.pos,
  );
  const customTips = useMemo(
    () => getAvailableCustomTips(session),
    [session],
  );
  const hasTreatPouch = snapshot.ownedItemIds.includes('treat_pouch');
  const fakePassCost = getFakePassPurchaseCost(snapshot.heat);
  const fakePassMarkedHeat = computeMarkedCashSpendHeat(fakePassCost);
  const launderAll = computeLaunderedPayout(snapshot.markedCash);
  const launder500 = computeLaunderedPayout(Math.min(500, snapshot.markedCash));

  // Automatisches Feld-für-Feld-Ziehen während der Bewegung (stoppt sofort bei Polizei-Interrupt)
  useEffect(() => {
    if (session.phase !== 'moving') return;
    const timer = window.setInterval(() => {
      setSession((prev) => advanceSessionMovementStep(prev));
    }, STEP_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [session.phase]);

  const previewTarget = useMemo(() => {
    if (session.phase === 'moving') {
      return session.pendingPath[session.pendingPath.length - 1] ?? null;
    }
    if (session.phase !== 'planning') return null;
    return hoveredOfferLocationPos ?? hoveredTile?.pos ?? null;
  }, [session.phase, session.pendingPath, hoveredOfferLocationPos, hoveredTile]);

  const routePreview = useMemo(() => {
    if (previewTarget === null) return null;
    return previewSessionRoute(session, previewTarget, avoidVisibleDanger);
  }, [session, previewTarget, avoidVisibleDanger]);

  const handleTileClick = useCallback(
    (pos: GridPos) => {
      setSession((prev) => startSessionRoute(prev, pos, avoidVisibleDanger));
    },
    [avoidVisibleDanger],
  );

  const handleOfferClick = useCallback(
    (locationId: string, opportunityId: string) => {
      setSession((prev) => {
        const loc = resolveLocationById(prev.grid, locationId);
        if (loc === undefined) return prev;
        if (samePos(prev.patrol.pos, loc.pos)) {
          return startSessionOpportunity(prev, opportunityId);
        }
        return startSessionRoute(prev, loc.pos, avoidVisibleDanger);
      });
    },
    [avoidVisibleDanger],
  );

  const activeMinigameOffer = useMemo(() => {
    const active = session.activeMinigame;
    if (active === null || active.opportunityId === undefined) return undefined;
    return snapshot.activeOffers.find(
      (offer) => offer.opportunityId === active.opportunityId,
    );
  }, [session.activeMinigame, snapshot.activeOffers]);

  const minigameTitle =
    session.activeMinigame?.purpose === 'raid'
      ? 'Großrazzia! Flucht'
      : session.activeMinigame?.purpose === 'checkpoint_escape'
        ? 'Polizeiflucht'
        : (activeMinigameOffer?.opportunity.title ?? 'Tresorknacken');

  const minigameControlsHint =
    session.activeMinigame?.minigameId === 'police_chase'
      ? 'WASD / PFEILE / KLICK: Zur grünen Fluchttür'
      : session.activeMinigame?.minigameId === 'dog_park_labyrinth'
        ? 'WASD / PFEILE: Pudel + Tor · LEERTASTE: Leckerli · ESC: Abbruch'
        : 'LEERTASTE / KLICK: Riegel treffen · ESC: Abbruch';

  const heatPercent = Math.min(100, Math.max(0, snapshot.heat));
  const apPercent = Math.min(100, Math.round((snapshot.apRemaining / snapshot.apMax) * 100));
  const currentNewspaperKey = `${snapshot.seed}-${snapshot.day}`;
  const showNewspaper =
    session.phase === 'planning' && dismissedNewspaperKey !== currentNewspaperKey;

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
              Vertical Slice v0.2 · Seed {snapshot.seed}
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

          <div className="flex min-w-44 flex-col gap-1">
            <div className="flex items-center justify-between gap-3 text-[10px] uppercase">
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
            <span className="text-[10px] text-noir-fog uppercase">Pass</span>
            <span className="font-bold text-noir-brass">
              {snapshot.fakePassDurability}×
            </span>
          </div>

          <div className="flex flex-col">
            <span className="text-[10px] text-noir-fog uppercase">Status</span>
            <span className="font-bold text-noir-sodium">{snapshot.status}</span>
          </div>

          {(snapshot.hasPoliceScanner || snapshot.bioSteaks > 0) && (
            <div className="flex flex-col">
              <span className="text-[10px] text-noir-fog uppercase">Ausrüstung</span>
              <span className="font-bold text-noir-rain">
                {snapshot.hasPoliceScanner ? 'Scanner' : ''}
                {snapshot.hasPoliceScanner && snapshot.bioSteaks > 0 ? ' · ' : ''}
                {snapshot.bioSteaks > 0 ? `${snapshot.bioSteaks}× Steak` : ''}
              </span>
            </div>
          )}

          <button
            type="button"
            onClick={() => setDismissedNewspaperKey(null)}
            className="border border-noir-brass bg-noir-void px-2 py-1 text-[10px] font-bold tracking-wider text-noir-brass uppercase hover:bg-noir-indigo"
          >
            Zeitung
          </button>

          <div className="border border-noir-slate bg-noir-void px-2 py-1 text-[10px] text-noir-rain">
            {CANVAS_WIDTH}×{CANVAS_HEIGHT} · {canvasScale}×
          </div>
        </div>
      </header>

      {/* Hauptbereich: ganzzahlig skalierte Pixel-Bühne (Karte ODER Minispiel) + Noir-Dossier */}
      <main className="flex min-h-0 flex-1 overflow-hidden">
        <section className="flex min-w-0 flex-1 flex-col">
          {session.phase === 'minigame' && session.activeMinigame !== null ? (
            <MinigameHost
              minigameId={session.activeMinigame.minigameId}
              title={minigameTitle}
              controlsHint={minigameControlsHint}
              context={session.activeMinigame.context}
              onComplete={(result) =>
                setSession((prev) => applySessionMinigameResult(prev, result))
              }
              onScaleChange={setCanvasScale}
            />
          ) : (
            <NoirCanvas
              key={session.seed}
              snapshot={snapshot}
              routePreview={routePreview}
              onTileHover={setHoveredTile}
              onTileClick={handleTileClick}
              onScaleChange={setCanvasScale}
            />
          )}

          <footer className="flex shrink-0 items-center justify-between gap-3 border-t border-noir-curb bg-noir-ink px-4 py-1.5 font-dossier text-[11px] text-noir-paper">
            {hoveredTile !== null && session.phase !== 'minigame' ? (
              <span className="truncate">
                Feld ({hoveredTile.pos.x}, {hoveredTile.pos.y}) ·{' '}
                <span className="text-noir-brass">
                  {hoveredTile.location?.name ?? TILE_LABELS[hoveredTile.tile]}
                </span>
                {routePreview !== null && routePreview.reachable && routePreview.tileCount > 0 && (
                  <span
                    className={
                      routePreview.apCost > snapshot.apRemaining
                        ? ' text-noir-siren-red'
                        : routePreview.dangerTileCount > 0
                          ? ' text-noir-marked'
                          : ' text-noir-hideout'
                    }
                  >
                    {' '}
                    · {routePreview.apCost} AP
                    {routePreview.dangerTileCount > 0
                      ? ` (${routePreview.dangerTileCount} Risiko)`
                      : ' (sicher)'}
                  </span>
                )}
              </span>
            ) : (
              <span className="truncate text-noir-ivory">
                {session.lastNotice ?? 'Bereit.'}
              </span>
            )}

            <span className="shrink-0 text-noir-fog">
              {snapshot.crimeAlert !== null
                ? `Alarm aktiv (${snapshot.crimeAlert.ticksRemaining} Ticks)`
                : 'Zu Fuß (1 Feld/AP)'}
            </span>
          </footer>
        </section>

        <aside className="flex w-76 shrink-0 flex-col gap-3 overflow-y-auto border-l border-noir-curb bg-noir-ink p-3">
          {/* Einsatz-Status / Aktuelle Aktionen */}
          <div className="border border-noir-curb bg-noir-indigo p-2.5">
            <h2 className="mb-1.5 font-dossier text-[11px] font-bold tracking-wider text-noir-brass uppercase">
              Aktionen & Route
            </h2>
            <div className="mb-2 border border-noir-sodium/70 bg-noir-void px-2 py-1 font-dossier text-[10px] text-noir-sodium">
              Blatt: {snapshot.newspaper.todayEvent.effectLabel}
            </div>

            {session.lastNotice !== null && (
              <p className="mb-2 border border-noir-slate bg-noir-void p-1.5 font-dossier text-[11px] leading-snug text-noir-ivory">
                {session.lastNotice}
              </p>
            )}

            {offersHere.length > 0 && session.phase === 'planning' && (
              <div className="mb-2 space-y-1.5">
                {offersHere.map((offer) => (
                  <button
                    key={offer.opportunityId}
                    type="button"
                    onClick={() =>
                      setSession((prev) =>
                        startSessionOpportunity(prev, offer.opportunityId),
                      )
                    }
                    className="w-full border border-noir-brass bg-noir-amber-deep px-2.5 py-1.5 text-left font-dossier text-xs font-bold text-noir-chalk transition-colors hover:bg-noir-amber"
                  >
                    {offer.opportunity.minigameId === 'dog_park_labyrinth'
                      ? `Pudel schnappen: ${offer.opportunity.title}`
                      : `Tresor knacken: ${offer.opportunity.title}`}
                  </button>
                ))}
              </div>
            )}

            {snapshot.vipDog !== null && session.phase === 'planning' && (
              <div className="mb-2 space-y-1.5 border border-noir-hideout bg-noir-void p-2 font-dossier text-[11px]">
                <div className="font-bold tracking-wider text-noir-money uppercase">
                  VIP-Pudel im Gepäck
                  {snapshot.vipDog.isPoliceChiefDog ? ' (Polizeichef!)' : ''}
                </div>
                <div className="text-[10px] text-noir-fog">
                  {snapshot.vipDog.fedToday
                    ? 'Satt & ruhig bis morgen.'
                    : 'Ohne Bio-Steak: +8 Heat nachts!'}
                </div>
                <button
                  type="button"
                  disabled={snapshot.vipDog.fedToday || snapshot.bioSteaks <= 0}
                  onClick={() => setSession((prev) => feedVipDog(prev))}
                  className="w-full border border-noir-money bg-noir-teal-shadow px-2 py-1 text-left text-noir-chalk hover:bg-noir-hideout disabled:cursor-not-allowed disabled:opacity-45"
                >
                  Bio-Steak verfüttern ({snapshot.bioSteaks}×)
                </button>
                {isAtHideout ? (
                  <button
                    type="button"
                    onClick={() => setSession((prev) => resolveVipDogRansom(prev))}
                    className="w-full border border-noir-marked bg-noir-amber-deep px-2 py-1 text-left text-noir-chalk hover:bg-noir-amber"
                  >
                    Lösegeld fordern (markiertes Geld)
                  </button>
                ) : (
                  <div className="text-[10px] text-noir-paper">
                    Lösegeld im Unterschlupf · Hehler im Pub.
                  </div>
                )}
              </div>
            )}

            {isAtPub && session.phase === 'planning' && (
              <div className="mb-2 space-y-2 border border-noir-plum bg-noir-void p-2 font-dossier text-[11px]">
                <div className="font-bold tracking-wider text-noir-sodium uppercase">
                  Pub · Zum Rostigen Nagel
                </div>

                {snapshot.vipDog !== null && (
                  <button
                    type="button"
                    onClick={() => setSession((prev) => fenceVipDogAtPub(prev))}
                    className="w-full border border-noir-money bg-noir-teal-shadow px-2 py-1 text-left font-bold text-noir-chalk hover:bg-noir-hideout"
                  >
                    VIP-Pudel verhökern (sauber + Status)
                  </button>
                )}

                <div className="flex gap-1">
                  <button
                    type="button"
                    onClick={() =>
                      setSession((prev) =>
                        toggleSessionBoardMode(prev, 'dynamic'),
                      )
                    }
                    className={`flex-1 border px-1.5 py-1 text-[10px] ${
                      snapshot.boardMode === 'dynamic'
                        ? 'border-noir-brass bg-noir-amber-deep text-noir-chalk'
                        : 'border-noir-slate bg-noir-indigo text-noir-fog'
                    }`}
                  >
                    Dynamisch
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setSession((prev) => toggleSessionBoardMode(prev, 'free'))
                    }
                    className={`flex-1 border px-1.5 py-1 text-[10px] ${
                      snapshot.boardMode === 'free'
                        ? 'border-noir-brass bg-noir-amber-deep text-noir-chalk'
                        : 'border-noir-slate bg-noir-indigo text-noir-fog'
                    }`}
                  >
                    Freie Karte
                  </button>
                </div>

                {customTips.length > 0 && (
                  <div className="space-y-1.5 border-t border-noir-slate pt-1.5">
                    <div className="text-[10px] text-noir-fog">
                      Wunsch-Tipps vom Barkeeper
                    </div>
                    {customTips.map((tip) => {
                      const cost = getTipCost(tip);
                      const heat = computeMarkedCashSpendHeat(cost);
                      return (
                        <div key={tip.id} className="space-y-1 border border-noir-curb p-1.5">
                          <div className="flex justify-between text-[10px] text-noir-ivory">
                            <span className="truncate">{tip.title}</span>
                            <span className="shrink-0 text-noir-brass">
                              {cost.toLocaleString('de-DE')} €
                            </span>
                          </div>
                          <div className="flex gap-1">
                            <button
                              type="button"
                              disabled={snapshot.cash < cost}
                              onClick={() =>
                                setSession((prev) =>
                                  buyCustomTipAtPub(prev, tip.id, 'clean'),
                                )
                              }
                              className="flex-1 border border-noir-brass bg-noir-amber-deep px-1.5 py-0.5 text-[10px] text-noir-chalk hover:bg-noir-amber disabled:opacity-45"
                            >
                              Sauber
                            </button>
                            <button
                              type="button"
                              disabled={snapshot.markedCash < cost}
                              onClick={() =>
                                setSession((prev) =>
                                  buyCustomTipAtPub(prev, tip.id, 'marked'),
                                )
                              }
                              className="flex-1 border border-noir-marked bg-noir-crimson-dark px-1.5 py-0.5 text-[10px] text-noir-chalk hover:bg-noir-crimson disabled:opacity-45"
                            >
                              Mark. (+{heat} H)
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {isAtWeaponShop && session.phase === 'planning' && (
              <div className="mb-2 space-y-2 border border-noir-crimson bg-noir-void p-2 font-dossier text-[11px]">
                <div className="font-bold tracking-wider text-noir-siren-red uppercase">
                  Eisen-Karl · Ausrüstung
                </div>

                {[
                  {
                    key: 'scanner',
                    label: snapshot.hasPoliceScanner
                      ? 'Scanner (im Besitz)'
                      : 'Polizeifunk-Scanner',
                    desc: 'Enttarnt alle Zivilstreifen sofort',
                    cost: POLICE_SCANNER_COST,
                    disabled: snapshot.hasPoliceScanner,
                    onBuy: (src: 'clean' | 'marked') =>
                      setSession((prev) => buyPoliceScannerAtShop(prev, src)),
                  },
                  {
                    key: 'pouch',
                    label: hasTreatPouch
                      ? 'Leckerli-Beutel (im Besitz)'
                      : 'Leckerli-Beutel',
                    desc: '+2 Leckerli im Hundepark',
                    cost: TREAT_POUCH_COST,
                    disabled: hasTreatPouch,
                    onBuy: (src: 'clean' | 'marked') =>
                      setSession((prev) => buyTreatPouchAtShop(prev, src)),
                  },
                  {
                    key: 'steak',
                    label: `Bio-Steak (${snapshot.bioSteaks}×)`,
                    desc: 'Hält den VIP-Pudel 1 Nacht still',
                    cost: BIO_STEAK_COST,
                    disabled: false,
                    onBuy: (src: 'clean' | 'marked') =>
                      setSession((prev) => buyBioSteakAtShop(prev, src)),
                  },
                ].map((item) => {
                  const heat = computeMarkedCashSpendHeat(item.cost);
                  return (
                    <div
                      key={item.key}
                      className="space-y-1 border border-noir-curb p-1.5"
                    >
                      <div className="flex justify-between text-[10px] text-noir-ivory">
                        <span>{item.label}</span>
                        <span className="text-noir-brass">
                          {item.cost.toLocaleString('de-DE')} €
                        </span>
                      </div>
                      <div className="text-[10px] text-noir-fog">{item.desc}</div>
                      <div className="flex gap-1">
                        <button
                          type="button"
                          disabled={item.disabled || snapshot.cash < item.cost}
                          onClick={() => item.onBuy('clean')}
                          className="flex-1 border border-noir-brass bg-noir-amber-deep px-1.5 py-0.5 text-[10px] text-noir-chalk hover:bg-noir-amber disabled:opacity-45"
                        >
                          Sauber
                        </button>
                        <button
                          type="button"
                          disabled={
                            item.disabled || snapshot.markedCash < item.cost
                          }
                          onClick={() => item.onBuy('marked')}
                          className="flex-1 border border-noir-marked bg-noir-crimson-dark px-1.5 py-0.5 text-[10px] text-noir-chalk hover:bg-noir-crimson disabled:opacity-45"
                        >
                          Mark. (+{heat} H)
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {isAtDudsDave && session.phase === 'planning' && (
              <div className="mb-2 space-y-2 border border-noir-marked bg-noir-void p-2 font-dossier text-[11px]">
                <div className="font-bold tracking-wider text-noir-marked uppercase">
                  Duds-Dave · Fälscher
                </div>
                <div className="space-y-1">
                  <button
                    type="button"
                    disabled={snapshot.markedCash <= 0}
                    onClick={() =>
                      setSession((prev) => launderMarkedCashAtDudsDave(prev))
                    }
                    className="w-full border border-noir-money bg-noir-teal-shadow px-2 py-1 text-left text-noir-chalk hover:bg-noir-hideout disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    Alles waschen (−{Math.round(DUDS_DAVE_LAUNDER_CUT * 100)} %):{' '}
                    +{launderAll.cleanPayout.toLocaleString('de-DE')} € sauber
                  </button>
                  {snapshot.markedCash >= 500 && (
                    <button
                      type="button"
                      onClick={() =>
                        setSession((prev) =>
                          launderMarkedCashAtDudsDave(prev, 500),
                        )
                      }
                      className="w-full border border-noir-curb bg-noir-indigo px-2 py-1 text-left text-noir-ivory hover:border-noir-money"
                    >
                      500 € waschen: +{launder500.cleanPayout.toLocaleString('de-DE')} € sauber
                    </button>
                  )}
                </div>

                <div className="space-y-1 border-t border-noir-slate pt-1.5">
                  <div className="text-[10px] text-noir-fog">
                    Falscher Pass ({FAKE_PASS_MAX_DURABILITY}×) ·{' '}
                    {fakePassCost.toLocaleString('de-DE')} €
                  </div>
                  <button
                    type="button"
                    disabled={
                      snapshot.fakePassDurability >= FAKE_PASS_MAX_DURABILITY ||
                      snapshot.cash < fakePassCost
                    }
                    onClick={() =>
                      setSession((prev) =>
                        buyFakePassAtDudsDave(prev, 'clean'),
                      )
                    }
                    className="w-full border border-noir-brass bg-noir-amber-deep px-2 py-1 text-left text-noir-chalk hover:bg-noir-amber disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    Pass kaufen (sauber)
                  </button>
                  <button
                    type="button"
                    disabled={
                      snapshot.fakePassDurability >= FAKE_PASS_MAX_DURABILITY ||
                      snapshot.markedCash < fakePassCost
                    }
                    onClick={() =>
                      setSession((prev) =>
                        buyFakePassAtDudsDave(prev, 'marked'),
                      )
                    }
                    className="w-full border border-noir-marked bg-noir-crimson-dark px-2 py-1 text-left text-noir-chalk hover:bg-noir-crimson disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    Pass markiert zahlen (+{fakePassMarkedHeat} Heat!)
                  </button>
                </div>
              </div>
            )}

            {!isAtDudsDave &&
              snapshot.markedCash > 0 &&
              (session.phase === 'planning' || session.phase === 'moving') && (
                <button
                  type="button"
                  onClick={() =>
                    setSession((prev) =>
                      startSessionRoute(
                        prev,
                        prev.grid.locations.duds_dave.pos,
                        avoidVisibleDanger,
                      ),
                    )
                  }
                  className="mb-2 w-full border border-noir-marked/70 bg-noir-void px-2 py-1 text-left font-dossier text-[11px] text-noir-marked hover:border-noir-marked"
                >
                  Markiertes Geld waschen → Duds-Dave
                </button>
              )}

            <label className="mb-2 flex cursor-pointer items-center gap-2 font-dossier text-[11px] text-noir-paper">
              <input
                type="checkbox"
                checked={avoidVisibleDanger}
                onChange={(event) => setAvoidVisibleDanger(event.target.checked)}
                className="accent-noir-sodium"
              />
              <span>Sichtbare Gefahrenzonen meiden</span>
            </label>

            <div className="flex gap-2">
              {session.phase === 'moving' && (
                <button
                  type="button"
                  onClick={() => setSession((prev) => cancelSessionRoute(prev))}
                  className="flex-1 border border-noir-slate bg-noir-void px-2 py-1 font-dossier text-[11px] text-noir-ivory hover:border-noir-brass"
                >
                  Stopp
                </button>
              )}

              <button
                type="button"
                disabled={session.phase !== 'planning' && session.phase !== 'moving'}
                onClick={() => setSession((prev) => endSessionDay(prev))}
                className={
                  snapshot.apRemaining === 0 && !isAtHideout
                    ? 'flex-1 border border-noir-siren-red bg-noir-crimson-dark px-2 py-1 font-dossier text-[11px] font-bold text-noir-chalk hover:bg-noir-crimson disabled:opacity-50'
                    : 'flex-1 border border-noir-curb bg-noir-void px-2 py-1 font-dossier text-[11px] text-noir-ivory hover:border-noir-sodium disabled:opacity-50'
                }
              >
                {isAtHideout ? 'Tag beenden' : 'Nacht-Rückzug (+5 Heat)'}
              </button>
            </div>
          </div>

          {/* Schwarzes Brett */}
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
                const loc = resolveLocationById(
                  snapshot.grid,
                  offer.opportunity.location,
                );
                const here =
                  loc !== undefined && samePos(snapshot.playerPos, loc.pos);

                return (
                  <li key={offer.opportunityId}>
                    <button
                      type="button"
                      disabled={session.phase !== 'planning' && session.phase !== 'moving'}
                      onMouseEnter={() =>
                        setHoveredOfferLocationPos(loc?.pos ?? null)
                      }
                      onMouseLeave={() => setHoveredOfferLocationPos(null)}
                      onClick={() =>
                        handleOfferClick(
                          offer.opportunity.location,
                          offer.opportunityId,
                        )
                      }
                      className={`w-full border p-2 text-left transition-colors disabled:opacity-60 ${
                        here
                          ? 'border-noir-brass bg-noir-amber-deep/40 hover:bg-noir-amber-deep/70'
                          : 'border-noir-slate bg-noir-void hover:border-noir-sodium'
                      }`}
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
                        <span>
                          {here ? 'Vor Ort — starten!' : `Ort: ${loc?.name ?? offer.opportunity.location}`}
                        </span>
                        {topOutcome !== undefined && (
                          <span
                            className={
                              topOutcome.isMarkedCash
                                ? 'text-noir-marked'
                                : 'text-noir-money'
                            }
                          >
                            {topOutcome.cash.toLocaleString('de-DE')} €
                            {topOutcome.isMarkedCash ? ' *' : ''}
                          </span>
                        )}
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>

          {/* Stadt-Legende */}
          <div className="border border-noir-curb bg-noir-indigo p-2.5">
            <h2 className="mb-1.5 font-dossier text-[11px] font-bold tracking-wider text-noir-brass uppercase">
              Stadt-Legende
            </h2>
            <ul className="space-y-1 text-xs text-noir-paper">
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

          {session.phase === 'game_over' && (
            <div className="mt-auto border-2 border-noir-brass bg-noir-void p-3 font-dossier text-xs">
              <div className="font-bold tracking-wider text-noir-brass uppercase">
                {session.endReason === 'busted' ? 'Festgenommen' : 'Run beendet'}
              </div>
              <p className="mt-1 text-noir-paper">
                Bargeld: {snapshot.cash.toLocaleString('de-DE')} € · Markiert:{' '}
                {snapshot.markedCash.toLocaleString('de-DE')} € · Status:{' '}
                {snapshot.status}
              </p>
              <button
                type="button"
                onClick={() => setSession(createGameSession(session.seed + 1))}
                className="mt-2 w-full border border-noir-brass bg-noir-amber-deep px-2 py-1 font-bold text-noir-chalk hover:bg-noir-amber"
              >
                Neuer Run
              </button>
            </div>
          )}
        </aside>
      </main>

      {showNewspaper && (
        <NewspaperModal
          edition={snapshot.newspaper}
          onClose={() => setDismissedNewspaperKey(currentNewspaperKey)}
        />
      )}

      {session.phase === 'interrupt' && session.activeInterrupt !== null && (
        <PoliceInterruptModal
          interrupt={session.activeInterrupt}
          heat={snapshot.heat}
          cash={snapshot.cash}
          fakePassDurability={snapshot.fakePassDurability}
          onChoose={(choice) =>
            setSession((prev) => resolveSessionCheckpoint(prev, choice))
          }
        />
      )}
    </div>
  );
}
