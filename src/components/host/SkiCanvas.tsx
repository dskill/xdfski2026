import { useRef, useEffect } from 'react';
import { CANVAS_WIDTH, CANVAS_HEIGHT } from '../../core/constants';
import { renderSkiFrame } from '../../rendering/skiRenderer';
import type { SkiState } from '../../rendering/skiRenderer';

interface Props {
  skiState: SkiState | null;
  phase: string;
  fillMode?: 'contain' | 'cover';
}

export default function SkiCanvas({ skiState, phase, fillMode = 'contain' }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const skiStateRef = useRef(skiState);
  const phaseRef = useRef(phase);

  useEffect(() => { skiStateRef.current = skiState; }, [skiState]);
  useEffect(() => { phaseRef.current = phase; }, [phase]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let raf: number;
    const render = () => {
      renderSkiFrame(ctx, skiStateRef.current, null);
      raf = requestAnimationFrame(render);
    };

    raf = requestAnimationFrame(render);
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <canvas
      ref={canvasRef}
      width={CANVAS_WIDTH}
      height={CANVAS_HEIGHT}
      className={`w-full h-full ${fillMode === 'cover' ? 'object-cover' : 'object-contain'}`}
    />
  );
}
