import { useRef, useState, useCallback, useEffect } from 'react';

interface Props {
  onInput: (x: number, y: number, magnitude: number) => void;
}

interface DragState {
  touchId: number; // claimed touch identifier
  startX: number;
  startY: number;
  currentX: number;
  currentY: number;
}

const RETRO = "'Press Start 2P', monospace";

export default function AnalogPadInput({ onInput }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<DragState | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const onInputRef = useRef(onInput);
  onInputRef.current = onInput;

  const getRect = () => containerRef.current?.getBoundingClientRect();

  const report = useCallback((nextX: number, nextY: number, startX: number, startY: number) => {
    const dx = nextX - startX;
    const dy = nextY - startY;
    const mag = Math.min(Math.hypot(dx, dy), 120);
    const x = Math.max(-1, Math.min(1, dx / 120));
    const y = Math.max(-1, Math.min(1, dy / 120));
    onInputRef.current(x, y, mag / 120);
  }, []);

  // Register touch listeners with { passive: false } to allow preventDefault
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const onTouchStart = (e: TouchEvent) => {
      e.preventDefault();
      if (dragRef.current) return;
      const rect = getRect();
      if (!rect) return;
      for (let i = 0; i < e.changedTouches.length; i++) {
        const t = e.changedTouches[i];
        const state: DragState = {
          touchId: t.identifier,
          startX: t.clientX - rect.left,
          startY: t.clientY - rect.top,
          currentX: t.clientX - rect.left,
          currentY: t.clientY - rect.top,
        };
        dragRef.current = state;
        setDrag(state);
        onInputRef.current(0, 0, 0);
        break;
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      e.preventDefault();
      const prev = dragRef.current;
      if (!prev) return;
      const rect = getRect();
      if (!rect) return;
      for (let i = 0; i < e.changedTouches.length; i++) {
        const t = e.changedTouches[i];
        if (t.identifier !== prev.touchId) continue;
        const cx = t.clientX - rect.left;
        const cy = t.clientY - rect.top;
        report(cx, cy, prev.startX, prev.startY);
        const next = { ...prev, currentX: cx, currentY: cy };
        dragRef.current = next;
        setDrag(next);
        break;
      }
    };

    const onTouchEnd = (e: TouchEvent) => {
      e.preventDefault();
      const prev = dragRef.current;
      if (!prev) return;
      for (let i = 0; i < e.changedTouches.length; i++) {
        if (e.changedTouches[i].identifier !== prev.touchId) continue;
        onInputRef.current(0, 0, 0);
        dragRef.current = null;
        setDrag(null);
        break;
      }
    };

    el.addEventListener('touchstart', onTouchStart, { passive: false });
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    el.addEventListener('touchend', onTouchEnd, { passive: false });
    el.addEventListener('touchcancel', onTouchEnd, { passive: false });
    return () => {
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
      el.removeEventListener('touchend', onTouchEnd);
      el.removeEventListener('touchcancel', onTouchEnd);
    };
  }, [report]);

  // Mouse fallback (desktop testing)
  const onMouseDown = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    const rect = getRect();
    if (!rect) return;
    const state: DragState = {
      touchId: -1,
      startX: e.clientX - rect.left,
      startY: e.clientY - rect.top,
      currentX: e.clientX - rect.left,
      currentY: e.clientY - rect.top,
    };
    dragRef.current = state;
    setDrag(state);
    onInputRef.current(0, 0, 0);
  }, []);

  useEffect(() => {
    const onWindowMouseMove = (e: MouseEvent) => {
      const prev = dragRef.current;
      if (!prev || prev.touchId !== -1) return;
      const rect = getRect();
      if (!rect) return;
      const cx = e.clientX - rect.left;
      const cy = e.clientY - rect.top;
      report(cx, cy, prev.startX, prev.startY);
      const next = { ...prev, currentX: cx, currentY: cy };
      dragRef.current = next;
      setDrag(next);
    };
    const onWindowMouseUp = () => {
      if (!dragRef.current || dragRef.current.touchId !== -1) return;
      onInputRef.current(0, 0, 0);
      dragRef.current = null;
      setDrag(null);
    };
    window.addEventListener('mousemove', onWindowMouseMove);
    window.addEventListener('mouseup', onWindowMouseUp);
    return () => {
      window.removeEventListener('mousemove', onWindowMouseMove);
      window.removeEventListener('mouseup', onWindowMouseUp);
    };
  }, [report]);

  const centerX = drag ? drag.startX : 0;
  const centerY = drag ? drag.startY : 0;
  const activeX = drag ? drag.currentX : 0;
  const activeY = drag ? drag.currentY : 0;
  const mag = drag ? Math.min(120, Math.hypot(activeX - centerX, activeY - centerY)) : 0;
  const ratio = drag ? Math.min(1, mag / 120) : 0;
  const angle = drag && mag > 1 ? Math.atan2(activeY - centerY, activeX - centerX) : 0;
  const thumbX = drag ? centerX + Math.cos(angle) * mag : 0;
  const thumbY = drag ? centerY + Math.sin(angle) * mag : 0;
  const powerColor = ratio < 0.4 ? '#4ECDC4' : ratio < 0.75 ? '#FFEAA7' : '#FF6B6B';

  return (
    <div
      ref={containerRef}
      className="w-full h-full relative touch-none select-none"
      style={{
        background: 'linear-gradient(180deg, rgba(0,0,0,0.08) 0%, rgba(0,0,0,0.18) 100%)',
        border: '2px solid rgba(255,255,255,0.2)',
        borderRadius: '4px',
        imageRendering: 'pixelated',
        backdropFilter: 'blur(1px)',
      }}
      onMouseDown={onMouseDown}
    >
      {/* Retro D-pad guide */}
      <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
        <svg className="w-48 h-48 opacity-40" viewBox="0 0 100 100">
          <rect x="42" y="8" width="16" height="84" fill="rgba(255,255,255,0.2)" rx="1" />
          <rect x="8" y="42" width="84" height="16" fill="rgba(255,255,255,0.2)" rx="1" />
          <polygon points="50,12 44,22 56,22" fill="rgba(255,255,255,0.3)" />
          <polygon points="50,88 44,78 56,78" fill="rgba(255,255,255,0.3)" />
          <polygon points="12,50 22,44 22,56" fill="rgba(255,255,255,0.3)" />
          <polygon points="88,50 78,44 78,56" fill="rgba(255,255,255,0.3)" />
        </svg>
      </div>

      {/* Label */}
      {!drag && (
        <div className="absolute top-3 left-0 right-0 text-center pointer-events-none">
          <p style={{ fontFamily: RETRO, fontSize: '8px', color: 'rgba(255,255,255,0.35)', letterSpacing: '1px' }}>
            STEER
          </p>
        </div>
      )}

      <svg className="absolute inset-0 w-full h-full pointer-events-none">
        {drag && (
          <>
            <line
              x1={centerX}
              y1={centerY}
              x2={activeX}
              y2={activeY}
              stroke="rgba(255,255,255,0.3)"
              strokeWidth="3"
              strokeDasharray="4,4"
              shapeRendering="crispEdges"
            />
            <rect
              x={thumbX - 12}
              y={thumbY - 12}
              width="24"
              height="24"
              rx="2"
              fill={powerColor}
              opacity="0.8"
              stroke="white"
              strokeWidth="2"
              shapeRendering="crispEdges"
            />
            <rect
              x={thumbX - 4}
              y={thumbY - 4}
              width="8"
              height="8"
              fill="white"
              opacity="0.9"
              shapeRendering="crispEdges"
            />
          </>
        )}
      </svg>

      {drag && (
        <div className="absolute bottom-3 left-1/2 -translate-x-1/2">
          <p style={{
            fontFamily: RETRO,
            fontSize: '9px',
            color: powerColor,
            textShadow: '1px 1px 0 rgba(0,0,0,0.8)',
            letterSpacing: '1px',
          }}>
            {Math.round(ratio * 100)}%
          </p>
        </div>
      )}
    </div>
  );
}
