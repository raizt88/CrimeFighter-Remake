import { useEffect, useRef, useState } from 'react';
import { mountCityStage } from '../cityStage.ts';
import { computeIntegerCanvasScale, type HoveredTileInfo, type HudSnapshot } from '../gameSnapshot.ts';
import { CANVAS_HEIGHT, CANVAS_WIDTH } from '../noirPalette.ts';

interface NoirCanvasProps {
  readonly snapshot: HudSnapshot;
  readonly onTileHover: (info: HoveredTileInfo | null) => void;
  readonly onScaleChange: (scale: number) => void;
}

export function NoirCanvas({ snapshot, onTileHover, onScaleChange }: NoirCanvasProps) {
  const frameRef = useRef<HTMLDivElement | null>(null);
  const hostRef = useRef<HTMLDivElement | null>(null);
  const hoverCallbackRef = useRef(onTileHover);
  const scaleCallbackRef = useRef(onScaleChange);
  const [scale, setScale] = useState(2);

  hoverCallbackRef.current = onTileHover;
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

    const controller = mountCityStage(host, snapshot, {
      onTileHover: (info) => hoverCallbackRef.current(info),
    });

    return () => controller.destroy();
  }, [snapshot]);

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
