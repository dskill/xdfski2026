import { useRef, useState, useCallback, useEffect } from 'react';

interface Props {
  onThrow: (dx: number, dy: number) => void;
  onAim?: (dx: number, dy: number) => void;
  cooldownMs?: number; // auto-fire interval in ms
}

const RETRO = "'Press Start 2P', monospace";
const DEADZONE = 15; // px from center before registering direction
const DEFAULT_COOLDOWN = 2000;

export default function SnowballInput({ onThrow, onAim, cooldownMs = DEFAULT_COOLDOWN }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [aimDir, setAimDir] = useState<{ dx: number; dy: number } | null>(null);
  const startRef = useRef<{ x: number; y: number } | null>(null);
  const currentRef = useRef<{ x: number; y: number } | null>(null);
  const aimRef = useRef<{ dx: number; dy: number } | null>(null);
  const lastFireRef = useRef(0);
  const fireIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const [cooldownPct, setCooldownPct] = useState(100);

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

  const tryFire = useCallback(() => {
    const aim = aimRef.current;
    if (!aim) return;
    const now = Date.now();
    if (now - lastFireRef.current >= cooldownMs) {
      lastFireRef.current = now;
      onThrow(aim.dx, aim.dy);
    }
  }, [onThrow, cooldownMs]);

  const updateAim = useCallback((start: { x: number; y: number }, current: { x: number; y: number }) => {
    const dx = current.x - start.x;
    const dy = current.y - start.y;
    const dist = Math.sqrt(dx * dx + dy * dy);
    if (dist > DEADZONE) {
      const dir = { dx: dx / dist, dy: dy / dist };
      aimRef.current = dir;
      setAimDir(dir);
      if (onAim) onAim(dir.dx, dir.dy);
      tryFire();
    } else {
      aimRef.current = null;
      setAimDir(null);
      if (onAim) onAim(0, 0);
    }
  }, [onAim, tryFire]);

  const startAutoFire = useCallback(() => {
    if (fireIntervalRef.current) return;
    fireIntervalRef.current = setInterval(() => {
      tryFire();
      // Update cooldown display
      const elapsed = Date.now() - lastFireRef.current;
      setCooldownPct(Math.min(100, (elapsed / cooldownMs) * 100));
    }, 50);
  }, [tryFire, cooldownMs]);

  const stopAutoFire = useCallback(() => {
    if (fireIntervalRef.current) {
      clearInterval(fireIntervalRef.current);
      fireIntervalRef.current = null;
    }
    setCooldownPct(100);
  }, []);

  const onStart = useCallback((e: React.TouchEvent | React.MouseEvent) => {
    e.preventDefault();
    const pos = getPos(e);
    startRef.current = pos;
    currentRef.current = pos;
    startAutoFire();
  }, [startAutoFire]);

  const onMove = useCallback((e: React.TouchEvent | React.MouseEvent) => {
    e.preventDefault();
    if (!startRef.current) return;
    const pos = getPos(e);
    currentRef.current = pos;
    updateAim(startRef.current, pos);
  }, [updateAim]);

  const onEnd = useCallback(() => {
    startRef.current = null;
    currentRef.current = null;
    aimRef.current = null;
    setAimDir(null);
    stopAutoFire();
    if (onAim) onAim(0, 0);
  }, [stopAutoFire, onAim]);

  // Window-level mouse listeners
  useEffect(() => {
    const onWindowMouseMove = (e: MouseEvent) => {
      if (!startRef.current) return;
      const pos = getPos(e);
      currentRef.current = pos;
      updateAim(startRef.current, pos);
    };
    const onWindowMouseUp = () => {
      if (!startRef.current) return;
      onEnd();
    };
    window.addEventListener('mousemove', onWindowMouseMove);
    window.addEventListener('mouseup', onWindowMouseUp);
    return () => {
      window.removeEventListener('mousemove', onWindowMouseMove);
      window.removeEventListener('mouseup', onWindowMouseUp);
    };
  }, [onEnd, updateAim]);

  // Cleanup on unmount
  useEffect(() => {
    return () => stopAutoFire();
  }, [stopAutoFire]);

  const active = aimDir !== null;
  const ready = cooldownPct >= 100;

  return (
    <div
      ref={containerRef}
      className="w-full h-full relative touch-none select-none"
      style={{
        background: 'linear-gradient(180deg, rgba(100,180,220,0.1) 0%, rgba(60,120,180,0.15) 100%)',
        border: `3px solid ${active ? 'rgba(135,206,235,0.4)' : 'rgba(135,206,235,0.2)'}`,
        borderRadius: '4px',
        imageRendering: 'pixelated',
      }}
      onTouchStart={onStart}
      onTouchMove={onMove}
      onTouchEnd={onEnd}
      onTouchCancel={onEnd}
      onMouseDown={onStart}
    >
      {/* Center crosshair + direction indicator */}
      <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
        {!startRef.current ? (
          <div className="flex flex-col items-center gap-2">
            {/* Crosshair icon */}
            <svg className="w-10 h-10" viewBox="0 0 40 40">
              <rect x="18" y="8" width="4" height="10" fill="rgba(255,255,255,0.2)" shapeRendering="crispEdges" />
              <rect x="18" y="22" width="4" height="10" fill="rgba(255,255,255,0.2)" shapeRendering="crispEdges" />
              <rect x="8" y="18" width="10" height="4" fill="rgba(255,255,255,0.2)" shapeRendering="crispEdges" />
              <rect x="22" y="18" width="10" height="4" fill="rgba(255,255,255,0.2)" shapeRendering="crispEdges" />
            </svg>
            <p style={{
              fontFamily: RETRO,
              fontSize: '7px',
              color: 'rgba(255,255,255,0.3)',
              letterSpacing: '1px',
            }}>
              AIM + AUTO FIRE
            </p>
          </div>
        ) : null}
      </div>

      {/* Active aiming visualization */}
      {startRef.current && currentRef.current && (
        <svg className="absolute inset-0 w-full h-full pointer-events-none">
          {/* Origin dot */}
          <rect
            x={(startRef.current?.x ?? 0) - 5}
            y={(startRef.current?.y ?? 0) - 5}
            width="10"
            height="10"
            fill="rgba(255,255,255,0.2)"
            shapeRendering="crispEdges"
          />
          {/* Direction line */}
          {active && (
            <line
              x1={startRef.current?.x ?? 0}
              y1={startRef.current?.y ?? 0}
              x2={(startRef.current?.x ?? 0) + (aimDir?.dx ?? 0) * 50}
              y2={(startRef.current?.y ?? 0) + (aimDir?.dy ?? 0) * 50}
              stroke={ready ? '#4ECDC4' : 'rgba(255,255,255,0.3)'}
              strokeWidth="4"
              shapeRendering="crispEdges"
            />
          )}
          {/* Touch point */}
          <rect
            x={(currentRef.current?.x ?? 0) - 7}
            y={(currentRef.current?.y ?? 0) - 7}
            width="14"
            height="14"
            fill={active ? (ready ? '#4ECDC4' : 'rgba(255,255,255,0.4)') : 'rgba(255,255,255,0.2)'}
            opacity="0.6"
            shapeRendering="crispEdges"
          />
        </svg>
      )}

      {/* Cooldown bar at bottom */}
      {startRef.current && active && !ready && (
        <div className="absolute bottom-2 left-1/2 -translate-x-1/2" style={{ width: '60%' }}>
          <div style={{
            height: '6px',
            border: '2px solid rgba(255,255,255,0.15)',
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
        </div>
      )}
    </div>
  );
}
