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

const RETRO = "'Press Start 2P', monospace";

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
  const cooldownPct = onCooldown ? Math.round((1 - cooldownRemaining / 2) * 100) : 100;

  return (
    <div
      ref={containerRef}
      className="w-full h-full relative touch-none select-none"
      style={{
        background: onCooldown
          ? 'linear-gradient(180deg, rgba(60,60,60,0.2) 0%, rgba(40,40,40,0.3) 100%)'
          : 'linear-gradient(180deg, rgba(100,180,220,0.1) 0%, rgba(60,120,180,0.15) 100%)',
        border: `3px solid ${onCooldown ? 'rgba(255,255,255,0.08)' : 'rgba(135,206,235,0.25)'}`,
        borderRadius: '4px',
        imageRendering: 'pixelated',
      }}
      onTouchStart={onStart}
      onTouchMove={onMove}
      onTouchEnd={onEnd}
      onTouchCancel={onEnd}
      onMouseDown={onStart}
    >
      {/* Instructions / Cooldown */}
      {!drag && (
        <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none gap-2">
          {onCooldown ? (
            <>
              {/* Retro cooldown bar */}
              <div style={{
                width: '60%',
                height: '10px',
                border: '2px solid rgba(255,255,255,0.2)',
                borderRadius: '2px',
                overflow: 'hidden',
              }}>
                <div style={{
                  width: `${cooldownPct}%`,
                  height: '100%',
                  backgroundColor: 'rgba(135,206,235,0.5)',
                  transition: 'width 50ms linear',
                }} />
              </div>
              <p style={{
                fontFamily: RETRO,
                fontSize: '7px',
                color: 'rgba(255,255,255,0.3)',
                letterSpacing: '1px',
              }}>
                RELOAD
              </p>
            </>
          ) : (
            <>
              {/* Retro snowball icon */}
              <svg className="w-10 h-10" viewBox="0 0 40 40">
                <rect x="14" y="14" width="12" height="12" fill="rgba(255,255,255,0.25)" rx="1" shapeRendering="crispEdges" />
                <rect x="16" y="12" width="8" height="2" fill="rgba(255,255,255,0.15)" shapeRendering="crispEdges" />
                <rect x="16" y="26" width="8" height="2" fill="rgba(255,255,255,0.15)" shapeRendering="crispEdges" />
                <rect x="12" y="16" width="2" height="8" fill="rgba(255,255,255,0.15)" shapeRendering="crispEdges" />
                <rect x="26" y="16" width="2" height="8" fill="rgba(255,255,255,0.15)" shapeRendering="crispEdges" />
              </svg>
              <p style={{
                fontFamily: RETRO,
                fontSize: '7px',
                color: 'rgba(255,255,255,0.3)',
                letterSpacing: '1px',
              }}>
                THROW
              </p>
            </>
          )}
        </div>
      )}

      {/* Drag visualization */}
      {drag?.active && (
        <svg className="absolute inset-0 w-full h-full pointer-events-none">
          {/* Pull-back line — pixelated dashes */}
          <line
            x1={drag.startX}
            y1={drag.startY}
            x2={drag.currentX}
            y2={drag.currentY}
            stroke="rgba(255,255,255,0.25)"
            strokeWidth="3"
            strokeDasharray="4,4"
            shapeRendering="crispEdges"
          />

          {/* Aim arrow (opposite direction) */}
          {power > 0.1 && (
            <line
              x1={drag.startX}
              y1={drag.startY}
              x2={arrowEndX}
              y2={arrowEndY}
              stroke={powerColor}
              strokeWidth="4"
              shapeRendering="crispEdges"
            />
          )}

          {/* Start / anchor — retro square */}
          <rect
            x={drag.startX - 5}
            y={drag.startY - 5}
            width="10"
            height="10"
            fill={powerColor}
            opacity="0.5"
            shapeRendering="crispEdges"
          />

          {/* Current touch point — the "snowball" */}
          <rect
            x={drag.currentX - 12}
            y={drag.currentY - 12}
            width="24"
            height="24"
            rx="2"
            fill="white"
            opacity="0.3"
            stroke="white"
            strokeWidth="2"
            shapeRendering="crispEdges"
          />
          {/* Inner pixel */}
          <rect
            x={drag.currentX - 4}
            y={drag.currentY - 4}
            width="8"
            height="8"
            fill="white"
            opacity="0.7"
            shapeRendering="crispEdges"
          />
        </svg>
      )}

      {/* Retro power bar */}
      {drag?.active && (
        <div className="absolute bottom-3 left-1/2 -translate-x-1/2" style={{ width: '75%' }}>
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
