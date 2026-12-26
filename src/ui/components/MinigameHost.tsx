import { useEffect, useRef, useState } from 'react';
import type { MinigameContext, MinigameResult } from '../../contracts/minigame.ts';
import { createMinigameInstance } from '../../minigames/registry.ts';
import { computeIntegerCanvasScale } from '../gameSnapshot.ts';
import { CANVAS_HEIGHT, CANVAS_WIDTH } from '../noirPalette.ts';
import { enqueuePixiLifecycle } from '../pixiLifecycle.ts';

interface MinigameHostProps {
  readonly minigameId: string;
  readonly title: string;
  readonly context: MinigameContext;
  readonly onComplete: (result: MinigameResult) => void;
  readonly onScaleChange: (scale: number) => void;
}

export function MinigameHost({
  minigameId,
  title,
  context,
  onComplete,
  onScaleChange,
}: MinigameHostProps) {
  const frameRef = useRef<HTMLDivElement | null>(null);
  const hostRef = useRef<HTMLDivElement | null>(null);
  const completeRef = useRef(onComplete);
  const scaleRef = useRef(onScaleChange);
  const [scale, setScale] = useState(2);
  const [loadError, setLoadError] = useState<string | null>(null);

  completeRef.current = onComplete;
  scaleRef.current = onScaleChange;

  useEffect(() => {
    const frame = frameRef.current;
    if (frame === null) return;

    const updateScale = () => {
      const nextScale = computeIntegerCanvasScale(
        Math.max(0, frame.clientWidth - 16),
        Math.max(0, frame.clientHeight - 56),
      );
      setScale(nextScale);
      scaleRef.current(nextScale);
    };

    updateScale();
    const observer = new ResizeObserver(updateScale);
    observer.observe(frame);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const host = hostRef.current;
    if (host === null) return;

    const instance = createMinigameInstance(minigameId);
    if (instance === undefined) {
      setLoadError(`Minispiel "${minigameId}" ist noch nicht registriert.`);
      return;
    }

    setLoadError(null);
    let cancelled = false;

    void enqueuePixiLifecycle(async () => {
      if (cancelled) return;
      try {
        await instance.mount(host, context, (result) => {
          if (!cancelled) {
            completeRef.current(result);
          }
        });
      } catch (err) {
        if (!cancelled) {
          const message =
            err instanceof Error ? err.message : 'Unbekannter Ladefehler';
          setLoadError(`Minispiel "${minigameId}" fehlgeschlagen: ${message}`);
        }
      }
    });

    return () => {
      cancelled = true;
      void enqueuePixiLifecycle(async () => {
        instance.destroy();
      });
    };
  }, [minigameId, context]);

  return (
    <div
      ref={frameRef}
      className="relative flex flex-1 flex-col items-center justify-center gap-2 overflow-hidden bg-noir-void p-2"
    >
      <div
        className="flex max-w-full flex-wrap items-center justify-between gap-2 border border-noir-amber bg-noir-ink px-3 py-1 font-dossier text-xs"
        style={{ width: `${CANVAS_WIDTH * scale}px` }}
      >
        <span className="font-bold tracking-wider text-noir-brass uppercase">
          Einsatz: {title}
        </span>
        <span className="text-noir-paper">
          LEERTASTE / KLICK: Riegel treffen · ESC: Abbruch
        </span>
      </div>

      {loadError !== null ? (
        <div className="border border-noir-siren-red bg-noir-crimson-dark p-4 font-dossier text-xs text-noir-chalk">
          {loadError}
          <button
            type="button"
            className="ml-4 border border-noir-ivory px-2 py-1 text-noir-ivory hover:bg-noir-void"
            onClick={() =>
              completeRef.current({
                outcome: 'escaped',
                lootCash: 0,
                isMarkedCash: false,
                heatDelta: 0,
              })
            }
          >
            Zurück zur Karte
          </button>
        </div>
      ) : (
        <div
          className="relative border border-noir-amber bg-noir-void shadow-[0_0_40px_rgba(0,0,0,0.9)]"
          style={{
            width: `${CANVAS_WIDTH * scale}px`,
            height: `${CANVAS_HEIGHT * scale}px`,
          }}
        >
          <div
            ref={hostRef}
            className="h-full w-full [&>canvas]:h-full [&>canvas]:w-full"
          />
          <span className="pointer-events-none absolute -top-px -left-px h-2 w-2 border-t border-l border-noir-brass" />
          <span className="pointer-events-none absolute -top-px -right-px h-2 w-2 border-t border-r border-noir-brass" />
          <span className="pointer-events-none absolute -bottom-px -left-px h-2 w-2 border-b border-l border-noir-brass" />
          <span className="pointer-events-none absolute -bottom-px -right-px h-2 w-2 border-b border-r border-noir-brass" />
        </div>
      )}
    </div>
  );
}
