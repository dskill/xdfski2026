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
  const angle = drag && mag > 1 ? Math.atan2(activeY - centerY, activeX - centerX) : 0;
  const thumbX = drag ? centerX + Math.cos(angle) * mag : 0;
  const thumbY = drag ? centerY + Math.sin(angle) * mag : 0;
  const powerColor = ratio < 0.4 ? '#4ECDC4' : ratio < 0.75 ? '#FFEAA7' : '#FF6B6B';

  return (
    <div
      ref={containerRef}
      className="w-full h-full relative touch-none select-none rounded-2xl bg-black/10"
      onTouchStart={onStart}
      onTouchMove={onTouchMove}
      onTouchEnd={onEnd}
      onTouchCancel={onEnd}
      onMouseDown={onStart}
    >
      <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
        <svg className="w-56 h-56 opacity-50" viewBox="0 0 100 100">
          <circle cx="50" cy="50" r="48" fill="none" stroke="rgba(255,255,255,0.35)" strokeWidth="2" strokeDasharray="6,4" />
          <line x1="50" y1="2" x2="50" y2="98" stroke="rgba(255,255,255,0.35)" strokeWidth="1" />
          <line x1="2" y1="50" x2="98" y2="50" stroke="rgba(255,255,255,0.35)" strokeWidth="1" />
        </svg>
      </div>

      <svg className="absolute inset-0 w-full h-full pointer-events-none">
        {drag?.active && (
          <>
            <line
              x1={centerX}
              y1={centerY}
              x2={activeX}
              y2={activeY}
              stroke="rgba(255,255,255,0.35)"
              strokeWidth="2"
              strokeDasharray="6,4"
            />
            <circle
              cx={thumbX}
              cy={thumbY}
              r="14"
              fill={powerColor}
              opacity="0.75"
            />
          </>
        )}
      </svg>

      {drag?.active && (
        <div className="absolute bottom-4 left-1/2 -translate-x-1/2 flex items-center gap-2 text-xs text-white/70">
          <span className="font-mono">X {(Math.round((thumbX - centerX) / 120 * 100)) / 100}</span>
          <span className="font-mono">Y {(Math.round((thumbY - centerY) / 120 * 100)) / 100}</span>
          <span className="font-mono">| {Math.round(ratio * 100)}%</span>
        </div>
      )}
    </div>
  );
}
