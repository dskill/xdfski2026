import { useRef, useState, useCallback, useEffect } from 'react';

interface Props {
  onThrow: (dx: number, dy: number, power: number) => void;
  cooldownRemaining: number; // 0 = ready, >0 = seconds remaining
}

interface DragState {
  startX: number;
  startY: number;
  currentX: number;
  currentY: number;
  active: boolean;
}

export default function SnowballInput({ onThrow, cooldownRemaining }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<DragState | null>(null);
  const dragRef = useRef<DragState | null>(null);

  const getPos = (e: React.TouchEvent | React.MouseEvent | TouchEvent | MouseEvent) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };

    if ('touches' in e) {
      const pointer = (e as TouchEvent).touches[0] || (e as TouchEvent).changedTouches[0];
      return { x: pointer.clientX - rect.left, y: pointer.clientY - rect.top };
    }
    const mouseEvent = e as MouseEvent;
    return { x: mouseEvent.clientX - rect.left, y: mouseEvent.clientY - rect.top };
  };

  const onStart = useCallback((e: React.TouchEvent | React.MouseEvent) => {
    if (cooldownRemaining > 0) return;
    e.preventDefault();
    const pos = getPos(e);
    const state = { startX: pos.x, startY: pos.y, currentX: pos.x, currentY: pos.y, active: true };
    setDrag(state);
    dragRef.current = state;
  }, [cooldownRemaining]);

  const onMove = useCallback((e: React.TouchEvent | React.MouseEvent) => {
    e.preventDefault();
    setDrag(prev => {
      if (!prev?.active) return prev;
      const pos = getPos(e);
      const next = { ...prev, currentX: pos.x, currentY: pos.y };
      dragRef.current = next;
      return next;
    });
  }, []);

  const onEnd = useCallback(() => {
    setDrag(prev => {
      if (!prev?.active) return null;

      const dx = prev.startX - prev.currentX;
      const dy = prev.startY - prev.currentY;
      const dist = Math.sqrt(dx * dx + dy * dy);

      if (dist > 15) {
        const power = Math.min(1, dist / 150);
        onThrow(dx / dist, dy / dist, power);
      }

      dragRef.current = null;
      return null;
    });
  }, [onThrow]);

  // Window-level mouse listeners for drag outside container
  useEffect(() => {
    const onWindowMouseMove = (e: MouseEvent) => {
      const prev = dragRef.current;
      if (!prev?.active) return;
      const pos = getPos(e);
      const next = { ...prev, currentX: pos.x, currentY: pos.y };
      dragRef.current = next;
      setDrag(next);
    };

    const onWindowMouseUp = () => {
      if (!dragRef.current?.active) return;
      onEnd();
    };

    window.addEventListener('mousemove', onWindowMouseMove);
    window.addEventListener('mouseup', onWindowMouseUp);
    return () => {
      window.removeEventListener('mousemove', onWindowMouseMove);
      window.removeEventListener('mouseup', onWindowMouseUp);
    };
  }, [onEnd]);

  // Calculate visual feedback
  let power = 0;
  let aimDx = 0;
  let aimDy = 0;
  let arrowEndX = 0;
  let arrowEndY = 0;

  if (drag?.active) {
    const dx = drag.startX - drag.currentX;
    const dy = drag.startY - drag.currentY;
    const dist = Math.sqrt(dx * dx + dy * dy);
    power = Math.min(1, dist / 150);

    if (dist > 5) {
      aimDx = dx / dist;
      aimDy = dy / dist;
      const arrowLen = Math.min(dist, 150) * 0.6;
      arrowEndX = drag.startX + aimDx * arrowLen;
      arrowEndY = drag.startY + aimDy * arrowLen;
    } else {
      arrowEndX = drag.startX;
      arrowEndY = drag.startY;
    }
  }

  const powerPct = power * 100;
  const powerColor = powerPct < 40 ? '#4ECDC4' : powerPct < 70 ? '#FFEAA7' : '#FF6B6B';
  const onCooldown = cooldownRemaining > 0;

  return (
    <div
      ref={containerRef}
      className="w-full h-full relative touch-none select-none rounded-2xl"
      style={{
        background: onCooldown
          ? 'radial-gradient(circle at center, rgba(100,100,100,0.15), transparent)'
          : 'radial-gradient(circle at center, rgba(135,206,235,0.1), transparent)',
      }}
      onTouchStart={onStart}
      onTouchMove={onMove}
      onTouchEnd={onEnd}
      onTouchCancel={onEnd}
      onMouseDown={onStart}
    >
      {/* Instructions / Cooldown */}
      {!drag && (
        <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
          {onCooldown ? (
            <>
              <div className="relative w-16 h-16">
                <svg className="w-16 h-16 -rotate-90" viewBox="0 0 36 36">
                  <circle cx="18" cy="18" r="15.9" fill="none" stroke="rgba(255,255,255,0.1)" strokeWidth="3" />
                  <circle
                    cx="18" cy="18" r="15.9" fill="none"
                    stroke="rgba(135,206,235,0.5)"
                    strokeWidth="3"
                    strokeDasharray={`${(1 - cooldownRemaining / 2) * 100} 100`}
                    strokeLinecap="round"
                  />
                </svg>
              </div>
              <p className="text-white/30 text-sm mt-2">Reloading...</p>
            </>
          ) : (
            <>
              <p className="text-white/30 text-base">Pull & release</p>
              <p className="text-white/20 text-xs">to throw snowball</p>
              <svg className="w-10 h-10 text-white/20 mt-2" viewBox="0 0 40 40">
                <circle cx="20" cy="20" r="8" fill="currentColor" opacity="0.4" />
                <circle cx="20" cy="20" r="16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeDasharray="4,3" />
              </svg>
            </>
          )}
        </div>
      )}

      {/* Drag visualization */}
      {drag?.active && (
        <svg className="absolute inset-0 w-full h-full pointer-events-none">
          {/* Pull-back line */}
          <line
            x1={drag.startX}
            y1={drag.startY}
            x2={drag.currentX}
            y2={drag.currentY}
            stroke="rgba(255,255,255,0.25)"
            strokeWidth="2"
            strokeDasharray="5,3"
          />

          {/* Aim arrow (opposite direction) */}
          {power > 0.1 && (
            <line
              x1={drag.startX}
              y1={drag.startY}
              x2={arrowEndX}
              y2={arrowEndY}
              stroke={powerColor}
              strokeWidth="3"
              strokeLinecap="round"
            />
          )}

          {/* Start / anchor point */}
          <circle
            cx={drag.startX}
            cy={drag.startY}
            r="6"
            fill={powerColor}
            opacity="0.5"
          />

          {/* Current touch point (the "ball") */}
          <circle
            cx={drag.currentX}
            cy={drag.currentY}
            r="14"
            fill="white"
            opacity="0.3"
            stroke="white"
            strokeWidth="2"
          />
        </svg>
      )}

      {/* Power bar */}
      {drag?.active && (
        <div className="absolute bottom-3 left-1/2 -translate-x-1/2 w-3/4">
          <div className="bg-white/10 rounded-full h-3 overflow-hidden">
            <div
              className="h-full rounded-full transition-all duration-75"
              style={{ width: `${powerPct}%`, backgroundColor: powerColor }}
            />
          </div>
        </div>
      )}
    </div>
  );
}
