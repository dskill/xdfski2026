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
      return { ...prev, currentX: pos.x, currentY: pos.y };
    });
  }, []);

  const onEnd = useCallback((e: React.TouchEvent | React.MouseEvent) => {
    e.preventDefault();
    setDrag(prev => {
      if (!prev?.active) return null;

      const dx = prev.startX - prev.currentX;
      const dy = prev.startY - prev.currentY;
      const dist = Math.sqrt(dx * dx + dy * dy);

      if (dist > 10) {
        // Map drag distance to power (max 200px → MAX_POWER)
        const power = Math.min(MAX_POWER, (dist / 200) * MAX_POWER);
        onShot(dx, dy, power);
      }

      return null;
    });
  }, [onShot]);

  // Calculate visual feedback
  let angle = 0;
  let power = 0;
  let arrowEndX = 0;
  let arrowEndY = 0;

  if (drag?.active) {
    const dx = drag.startX - drag.currentX;
    const dy = drag.startY - drag.currentY;
    const dist = Math.sqrt(dx * dx + dy * dy);
    power = Math.min(MAX_POWER, (dist / 200) * MAX_POWER);
    angle = Math.atan2(dy, dx);

    // Arrow points in the direction the ball will go (opposite of drag)
    const arrowLen = Math.min(dist, 200);
    arrowEndX = drag.startX + (dx / dist) * arrowLen * 0.5;
    arrowEndY = drag.startY + (dy / dist) * arrowLen * 0.5;
  }

  const powerPct = (power / MAX_POWER) * 100;
  const powerColor = powerPct < 40 ? '#4ECDC4' : powerPct < 70 ? '#FFEAA7' : '#FF6B6B';

  return (
    <div
      ref={containerRef}
      className="w-full h-full relative touch-none select-none rounded-2xl"
      style={{ background: 'radial-gradient(circle at center, rgba(255,255,255,0.05), transparent)' }}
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
        <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
          <p className="text-white/30 text-lg">Drag to aim</p>
          <p className="text-white/20 text-sm">Release to shoot</p>
          <svg className="w-16 h-16 text-white/20 mt-4" viewBox="0 0 64 64">
            <circle cx="32" cy="32" r="28" fill="none" stroke="currentColor" strokeWidth="2" strokeDasharray="8,6" />
            <line x1="32" y1="32" x2="32" y2="8" stroke="currentColor" strokeWidth="2" />
            <polygon points="26,12 32,4 38,12" fill="currentColor" />
          </svg>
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
            strokeWidth="2"
            strokeDasharray="6,4"
          />

          {/* Arrow showing shot direction */}
          <line
            x1={drag.startX}
            y1={drag.startY}
            x2={arrowEndX}
            y2={arrowEndY}
            stroke={powerColor}
            strokeWidth="3"
          />

          {/* Start point */}
          <circle
            cx={drag.startX}
            cy={drag.startY}
            r="8"
            fill={powerColor}
            opacity="0.6"
          />

          {/* Current touch point */}
          <circle
            cx={drag.currentX}
            cy={drag.currentY}
            r="12"
            fill="none"
            stroke="white"
            strokeWidth="2"
            opacity="0.5"
          />
        </svg>
      )}

      {/* Power indicator */}
      {drag?.active && (
        <div className="absolute bottom-4 left-1/2 -translate-x-1/2 w-48">
          <div className="bg-white/10 rounded-full h-4 overflow-hidden">
            <div
              className="h-full rounded-full transition-all duration-75"
              style={{
                width: `${powerPct}%`,
                backgroundColor: powerColor,
              }}
            />
          </div>
          <p className="text-center text-white/50 text-xs mt-1">
            Power: {Math.round(powerPct)}%
          </p>
        </div>
      )}
    </div>
  );
}
