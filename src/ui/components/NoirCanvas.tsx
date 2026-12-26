import { useEffect, useRef, useState } from 'react';
import type { GridPos } from '../../engine/grid.ts';
import type { RoutePreview } from '../../engine/pathfinding.ts';
import { mountCityStage, type CityStageController } from '../cityStage.ts';
import {
  computeIntegerCanvasScale,
  type HoveredTileInfo,
  type HudSnapshot,
} from '../gameSnapshot.ts';
import { CANVAS_HEIGHT, CANVAS_WIDTH } from '../noirPalette.ts';

interface NoirCanvasProps {
  readonly snapshot: HudSnapshot;
  readonly routePreview: RoutePreview | null;
  readonly onTileHover: (info: HoveredTileInfo | null) => void;
  readonly onTileClick: (pos: GridPos) => void;
  readonly onScaleChange: (scale: number) => void;
}

export function NoirCanvas({
  snapshot,
  routePreview,
  onTileHover,
  onTileClick,
  onScaleChange,
}: NoirCanvasProps) {
  const frameRef = useRef<HTMLDivElement | null>(null);
  const hostRef = useRef<HTMLDivElement | null>(null);
  const controllerRef = useRef<CityStageController | null>(null);
  const initialSnapshotRef = useRef(snapshot);
  const hoverCallbackRef = useRef(onTileHover);
  const clickCallbackRef = useRef(onTileClick);
  const scaleCallbackRef = useRef(onScaleChange);
  const [scale, setScale] = useState(2);

  hoverCallbackRef.current = onTileHover;
  clickCallbackRef.current = onTileClick;
  scaleCallbackRef.current = onScaleChange;

  useEffect(() => {
    const frame = frameRef.current;
    if (frame === null) return;

    const updateScale = () => {
      const nextScale = computeIntegerCanvasScale(
        Math.max(0, frame.clientWidth - 16),
        Math.max(0, frame.clientHeight - 16),
      );
      setScale(nextScale);
      scaleCallbackRef.current(nextScale);
    };

    updateScale();
    const observer = new ResizeObserver(updateScale);
    observer.observe(frame);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const host = hostRef.current;
    if (host === null) return;

    const controller = mountCityStage(host, initialSnapshotRef.current, {
      onTileHover: (info) => hoverCallbackRef.current(info),
      onTileClick: (pos) => clickCallbackRef.current(pos),
    });
    controllerRef.current = controller;

    return () => {
      controllerRef.current = null;
      controller.destroy();
    };
  }, []);

  useEffect(() => {
    controllerRef.current?.update(snapshot, routePreview);
  }, [snapshot, routePreview]);

  return (
    <div
      ref={frameRef}
      className="relative flex flex-1 items-center justify-center overflow-hidden bg-noir-void p-2"
    >
      <div
        className="relative border border-noir-curb bg-noir-void shadow-[0_0_40px_rgba(0,0,0,0.85)]"
        style={{
          width: `${CANVAS_WIDTH * scale}px`,
          height: `${CANVAS_HEIGHT * scale}px`,
        }}
      >
        <div
          ref={hostRef}
          className="h-full w-full [&>canvas]:h-full [&>canvas]:w-full"
        />
        <span className="pointer-events-none absolute -top-px -left-px h-2 w-2 border-t border-l border-noir-sodium" />
        <span className="pointer-events-none absolute -top-px -right-px h-2 w-2 border-t border-r border-noir-sodium" />
        <span className="pointer-events-none absolute -bottom-px -left-px h-2 w-2 border-b border-l border-noir-sodium" />
        <span className="pointer-events-none absolute -bottom-px -right-px h-2 w-2 border-b border-r border-noir-sodium" />
      </div>
    </div>
  );
}
