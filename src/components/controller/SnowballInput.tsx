import { useRef, useState, useCallback, useEffect } from 'react';

interface Props {
  onThrow: (dx: number, dy: number) => void;
  onAim?: (dx: number, dy: number) => void;
  cooldownMs?: number;
}

const RETRO = "'Press Start 2P', monospace";
const DEADZONE = 15;
const DEFAULT_COOLDOWN = 2000;

export default function SnowballInput({ onThrow, onAim, cooldownMs = DEFAULT_COOLDOWN }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [aimDir, setAimDir] = useState<{ dx: number; dy: number } | null>(null);
  const touchIdRef = useRef<number | null>(null); // claimed touch identifier
  const startRef = useRef<{ x: number; y: number } | null>(null);
  const currentRef = useRef<{ x: number; y: number } | null>(null);
  const aimRef = useRef<{ dx: number; dy: number } | null>(null);
  const lastFireRef = useRef(0);
  const fireIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const [cooldownPct, setCooldownPct] = useState(100);
  // For rendering — need state versions of start/current
  const [startPos, setStartPos] = useState<{ x: number; y: number } | null>(null);
  const [currentPos, setCurrentPos] = useState<{ x: number; y: number } | null>(null);

  const getRect = () => containerRef.current?.getBoundingClientRect();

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

  const clearState = useCallback(() => {
    touchIdRef.current = null;
    startRef.current = null;
    currentRef.current = null;
    aimRef.current = null;
    setAimDir(null);
    setStartPos(null);
    setCurrentPos(null);
    stopAutoFire();
    if (onAim) onAim(0, 0);
  }, [stopAutoFire, onAim]);

  const onTouchStart = useCallback((e: React.TouchEvent) => {
    e.preventDefault();
    if (touchIdRef.current !== null) return; // already tracking a touch
    const rect = getRect();
    if (!rect) return;
    for (let i = 0; i < e.changedTouches.length; i++) {
      const t = e.changedTouches[i];
      const pos = { x: t.clientX - rect.left, y: t.clientY - rect.top };
      touchIdRef.current = t.identifier;
      startRef.current = pos;
      currentRef.current = pos;
      setStartPos(pos);
      setCurrentPos(pos);
      startAutoFire();
      break;
    }
  }, [startAutoFire]);

  const onTouchMove = useCallback((e: React.TouchEvent) => {
    e.preventDefault();
    if (touchIdRef.current === null || !startRef.current) return;
    const rect = getRect();
    if (!rect) return;
    for (let i = 0; i < e.changedTouches.length; i++) {
      const t = e.changedTouches[i];
      if (t.identifier !== touchIdRef.current) continue;
      const pos = { x: t.clientX - rect.left, y: t.clientY - rect.top };
      currentRef.current = pos;
      setCurrentPos(pos);
      updateAim(startRef.current, pos);
      break;
    }
  }, [updateAim]);

  const onTouchEnd = useCallback((e: React.TouchEvent) => {
    e.preventDefault();
    if (touchIdRef.current === null) return;
    for (let i = 0; i < e.changedTouches.length; i++) {
      if (e.changedTouches[i].identifier !== touchIdRef.current) continue;
      clearState();
      break;
    }
  }, [clearState]);

  // Mouse fallback (desktop testing)
  const onMouseDown = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    const rect = getRect();
    if (!rect) return;
    const pos = { x: e.clientX - rect.left, y: e.clientY - rect.top };
    touchIdRef.current = -1; // sentinel for mouse
    startRef.current = pos;
    currentRef.current = pos;
    setStartPos(pos);
    setCurrentPos(pos);
    startAutoFire();
  }, [startAutoFire]);

  useEffect(() => {
    const onWindowMouseMove = (e: MouseEvent) => {
      if (touchIdRef.current !== -1 || !startRef.current) return;
      const rect = getRect();
      if (!rect) return;
      const pos = { x: e.clientX - rect.left, y: e.clientY - rect.top };
      currentRef.current = pos;
      setCurrentPos(pos);
      updateAim(startRef.current, pos);
    };
    const onWindowMouseUp = () => {
      if (touchIdRef.current !== -1) return;
      clearState();
    };
    window.addEventListener('mousemove', onWindowMouseMove);
    window.addEventListener('mouseup', onWindowMouseUp);
    return () => {
      window.removeEventListener('mousemove', onWindowMouseMove);
      window.removeEventListener('mouseup', onWindowMouseUp);
    };
  }, [clearState, updateAim]);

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
      onTouchStart={onTouchStart}
      onTouchMove={onTouchMove}
      onTouchEnd={onTouchEnd}
      onTouchCancel={onTouchEnd}
      onMouseDown={onMouseDown}
    >
      {/* Center crosshair + label */}
      <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
        {!startPos && (
          <div className="flex flex-col items-center gap-2">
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
        )}
      </div>

      {/* Active aiming visualization */}
      {startPos && currentPos && (
        <svg className="absolute inset-0 w-full h-full pointer-events-none">
          <rect
            x={startPos.x - 5}
            y={startPos.y - 5}
            width="10"
            height="10"
            fill="rgba(255,255,255,0.2)"
            shapeRendering="crispEdges"
          />
          {active && aimDir && (
            <line
              x1={startPos.x}
              y1={startPos.y}
              x2={startPos.x + aimDir.dx * 50}
              y2={startPos.y + aimDir.dy * 50}
              stroke={ready ? '#4ECDC4' : 'rgba(255,255,255,0.3)'}
              strokeWidth="4"
              shapeRendering="crispEdges"
            />
          )}
          <rect
            x={currentPos.x - 7}
            y={currentPos.y - 7}
            width="14"
            height="14"
            fill={active ? (ready ? '#4ECDC4' : 'rgba(255,255,255,0.4)') : 'rgba(255,255,255,0.2)'}
            opacity="0.6"
            shapeRendering="crispEdges"
          />
        </svg>
      )}

      {/* Cooldown bar */}
      {startPos && active && !ready && (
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
