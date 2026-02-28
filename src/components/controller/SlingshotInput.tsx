import { useRef, useState, useCallback } from 'react';
import { MAX_POWER } from '../../core/constants';

interface Props {
  onShot: (dx: number, dy: number, power: number) => void;
}

interface DragState {
  startX: number;
  startY: number;
  currentX: number;
  currentY: number;
  active: boolean;
}

const RETRO = "'Press Start 2P', monospace";

export default function SlingshotInput({ onShot }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<DragState | null>(null);

  const getPos = (e: React.TouchEvent | React.MouseEvent) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };

    if ('touches' in e) {
      return {
        x: e.touches[0].clientX - rect.left,
        y: e.touches[0].clientY - rect.top,
      };
    }
    return {
      x: (e as React.MouseEvent).clientX - rect.left,
      y: (e as React.MouseEvent).clientY - rect.top,
    };
  };

  const onStart = useCallback((e: React.TouchEvent | React.MouseEvent) => {
    e.preventDefault();
    const pos = getPos(e);
    setDrag({ startX: pos.x, startY: pos.y, currentX: pos.x, currentY: pos.y, active: true });
  }, []);

  const onMove = useCallback((e: React.TouchEvent | React.MouseEvent) => {
    e.preventDefault();
    setDrag(prev => {
      if (!prev?.active) return prev;
      const pos = getPos(e);
      // Ski steering is lateral only: lock drag visualization to startY.
      return { ...prev, currentX: pos.x, currentY: prev.startY };
    });
  }, []);

  const onEnd = useCallback((e: React.TouchEvent | React.MouseEvent) => {
    e.preventDefault();
    setDrag(prev => {
      if (!prev?.active) return null;

      const dx = prev.startX - prev.currentX;
      const dist = Math.abs(dx);

      if (dist > 10) {
        // Map drag distance to power (max 200px → MAX_POWER)
        const power = Math.min(MAX_POWER, (dist / 200) * MAX_POWER);
        onShot(dx, 0, power);
      }

      return null;
    });
  }, [onShot]);

  // Calculate visual feedback
  let power = 0;
  let arrowEndX = 0;
  let arrowEndY = 0;

  if (drag?.active) {
    const dx = drag.startX - drag.currentX;
    const dist = Math.abs(dx);
    power = Math.min(MAX_POWER, (dist / 200) * MAX_POWER);

    if (dist > 0) {
      // Arrow points in the steering direction (left/right only).
      const arrowLen = Math.min(dist, 200);
      arrowEndX = drag.startX + (dx / dist) * arrowLen * 0.5;
      arrowEndY = drag.startY;
    } else {
      arrowEndX = drag.startX;
      arrowEndY = drag.startY;
    }
  }

  const powerPct = (power / MAX_POWER) * 100;
  const powerColor = powerPct < 40 ? '#4ECDC4' : powerPct < 70 ? '#FFEAA7' : '#FF6B6B';

  return (
    <div
      ref={containerRef}
      className="w-full h-full relative touch-none select-none"
      style={{
        background: 'linear-gradient(180deg, rgba(0,0,0,0.15) 0%, rgba(0,0,0,0.25) 100%)',
        border: '3px solid rgba(255,255,255,0.15)',
        borderRadius: '4px',
        imageRendering: 'pixelated',
      }}
      onTouchStart={onStart}
      onTouchMove={onMove}
      onTouchEnd={onEnd}
      onMouseDown={onStart}
      onMouseMove={onMove}
      onMouseUp={onEnd}
      onMouseLeave={onEnd}
    >
      {/* Instructions */}
      {!drag && (
        <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none gap-2">
          <svg className="w-14 h-14 opacity-40" viewBox="0 0 64 64">
            {/* Horizontal arrow bar */}
            <rect x="8" y="28" width="48" height="8" fill="rgba(255,255,255,0.25)" rx="1" shapeRendering="crispEdges" />
            {/* Left arrow */}
            <polygon points="14,24 6,32 14,40" fill="rgba(255,255,255,0.3)" />
            {/* Right arrow */}
            <polygon points="50,24 58,32 50,40" fill="rgba(255,255,255,0.3)" />
          </svg>
          <p style={{
            fontFamily: RETRO,
            fontSize: '7px',
            color: 'rgba(255,255,255,0.3)',
            letterSpacing: '1px',
          }}>
            DRAG L/R
          </p>
        </div>
      )}

      {/* Drag visualization */}
      {drag?.active && (
        <svg className="absolute inset-0 w-full h-full pointer-events-none">
          {/* Drag line */}
          <line
            x1={drag.startX}
            y1={drag.startY}
            x2={drag.currentX}
            y2={drag.currentY}
            stroke="rgba(255,255,255,0.3)"
            strokeWidth="3"
            strokeDasharray="4,4"
            shapeRendering="crispEdges"
          />

          {/* Arrow showing shot direction */}
          <line
            x1={drag.startX}
            y1={drag.startY}
            x2={arrowEndX}
            y2={arrowEndY}
            stroke={powerColor}
            strokeWidth="4"
            shapeRendering="crispEdges"
          />

          {/* Start point — retro square */}
          <rect
            x={drag.startX - 7}
            y={drag.startY - 7}
            width="14"
            height="14"
            fill={powerColor}
            opacity="0.6"
            shapeRendering="crispEdges"
          />

          {/* Current touch point — retro square */}
          <rect
            x={drag.currentX - 10}
            y={drag.currentY - 10}
            width="20"
            height="20"
            rx="2"
            fill="none"
            stroke="white"
            strokeWidth="2"
            opacity="0.5"
            shapeRendering="crispEdges"
          />
        </svg>
      )}

      {/* Power indicator */}
      {drag?.active && (
        <div className="absolute bottom-3 left-1/2 -translate-x-1/2" style={{ width: '80%' }}>
          <div style={{
            height: '8px',
            border: '2px solid rgba(255,255,255,0.2)',
            borderRadius: '2px',
            overflow: 'hidden',
          }}>
            <div style={{
              width: `${powerPct}%`,
              height: '100%',
              backgroundColor: powerColor,
              transition: 'width 75ms linear',
            }} />
          </div>
          <p style={{
            fontFamily: RETRO,
            fontSize: '7px',
            color: powerColor,
            textAlign: 'center',
            marginTop: '2px',
            textShadow: '1px 1px 0 rgba(0,0,0,0.8)',
            letterSpacing: '1px',
          }}>
            PWR {Math.round(powerPct)}%
          </p>
        </div>
      )}
    </div>
  );
}
