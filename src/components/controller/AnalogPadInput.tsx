import { useRef, useState, useCallback, useEffect } from 'react';

interface Props {
  onInput: (x: number, y: number, magnitude: number) => void;
}

interface DragState {
  startX: number;
  startY: number;
  currentX: number;
  currentY: number;
  active: boolean;
}

const RETRO = "'Press Start 2P', monospace";

export default function AnalogPadInput({ onInput }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<DragState | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const onInputRef = useRef(onInput);
  onInputRef.current = onInput;

  const getPos = (e: React.TouchEvent | React.MouseEvent | TouchEvent | MouseEvent) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };

    if ('touches' in e) {
      const pointer = e.touches[0];
      return { x: pointer.clientX - rect.left, y: pointer.clientY - rect.top };
    }

    const mouseEvent = e as MouseEvent;
    return { x: mouseEvent.clientX - rect.left, y: mouseEvent.clientY - rect.top };
  };

  const report = useCallback((nextX: number, nextY: number, startX: number, startY: number) => {
    const dx = nextX - startX;
    const dy = nextY - startY;
    const mag = Math.min(Math.hypot(dx, dy), 120);
    const x = Math.max(-1, Math.min(1, dx / 120));
    const y = Math.max(-1, Math.min(1, dy / 120));
    onInputRef.current(x, y, mag / 120);
  }, []);

  const onStart = useCallback((e: React.TouchEvent | React.MouseEvent) => {
    e.preventDefault();
    const pos = getPos(e);
    const state = { startX: pos.x, startY: pos.y, currentX: pos.x, currentY: pos.y, active: true };
    setDrag(state);
    dragRef.current = state;
    onInputRef.current(0, 0, 0);
  }, []);

  const onTouchMove = useCallback((e: React.TouchEvent) => {
    e.preventDefault();
    setDrag((prev) => {
      if (!prev?.active) return prev;
      const pos = getPos(e);
      report(pos.x, pos.y, prev.startX, prev.startY);
      const next = { ...prev, currentX: pos.x, currentY: pos.y };
      dragRef.current = next;
      return next;
    });
  }, [report]);

  const onEnd = useCallback(() => {
    setDrag((prev) => {
      if (!prev?.active) return prev;
      onInputRef.current(0, 0, 0);
      dragRef.current = null;
      return null;
    });
  }, []);

  // Window-level mouse listeners so dragging outside the pad still tracks
  useEffect(() => {
    const onWindowMouseMove = (e: MouseEvent) => {
      const prev = dragRef.current;
      if (!prev?.active) return;
      const pos = getPos(e);
      report(pos.x, pos.y, prev.startX, prev.startY);
      const next = { ...prev, currentX: pos.x, currentY: pos.y };
      dragRef.current = next;
      setDrag(next);
    };

    const onWindowMouseUp = () => {
      if (!dragRef.current?.active) return;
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

  const activeX = drag?.active ? drag.currentX : drag?.startX;
  const activeY = drag?.active ? drag.currentY : drag?.startY;
  const centerX = drag ? drag.startX : 0;
  const centerY = drag ? drag.startY : 0;
  const mag = drag && activeX !== undefined && activeY !== undefined
    ? Math.min(120, Math.hypot(activeX - centerX, activeY - centerY))
    : 0;
  const ratio = drag ? Math.min(1, mag / 120) : 0;
  const angle = drag && mag > 1 ? Math.atan2(activeY! - centerY, activeX! - centerX) : 0;
  const thumbX = drag ? centerX + Math.cos(angle) * mag : 0;
  const thumbY = drag ? centerY + Math.sin(angle) * mag : 0;
  const powerColor = ratio < 0.4 ? '#4ECDC4' : ratio < 0.75 ? '#FFEAA7' : '#FF6B6B';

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
      onTouchMove={onTouchMove}
      onTouchEnd={onEnd}
      onTouchCancel={onEnd}
      onMouseDown={onStart}
    >
      {/* Retro D-pad guide */}
      <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
        <svg className="w-48 h-48 opacity-40" viewBox="0 0 100 100">
          {/* Pixelated crosshair */}
          <rect x="42" y="8" width="16" height="84" fill="rgba(255,255,255,0.2)" rx="1" />
          <rect x="8" y="42" width="84" height="16" fill="rgba(255,255,255,0.2)" rx="1" />
          {/* Arrow indicators */}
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
        {drag?.active && (
          <>
            {/* Pixelated drag line */}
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
            {/* Thumb — retro square */}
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
            {/* Inner pixel dot */}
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

      {/* Retro power readout */}
      {drag?.active && (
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
