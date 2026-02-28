import { useRef, useEffect } from 'react';
import { CANVAS_WIDTH, CANVAS_HEIGHT } from '../../core/constants';
import { renderFrame, reconstructTerrain } from '../../rendering/canvasRenderer';
import { createCamera, updateCamera } from '../../rendering/camera';
import type { PlayerState } from '../../core/types';

interface Props {
  players: Record<string, PlayerState>;
  level: {
    terrain: number[];
    terrainStep: number;
    teeX: number;
    teeY: number;
    holeX: number;
    holeY: number;
    width: number;
  } | null;
  holeNumber: number;
  phase: string;
  countdown: number;
}

export default function GameCanvas({ players, level, holeNumber, phase, countdown }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const cameraRef = useRef(createCamera());
  const terrainRef = useRef<number[] | null>(null);
  const levelRef = useRef(level);
  const playersRef = useRef(players);
  const holeRef = useRef(holeNumber);
  const phaseRef = useRef(phase);
  const countdownRef = useRef(countdown);

  // Update refs
  useEffect(() => { playersRef.current = players; }, [players]);
  useEffect(() => { holeRef.current = holeNumber; }, [holeNumber]);
  useEffect(() => { phaseRef.current = phase; }, [phase]);
  useEffect(() => { countdownRef.current = countdown; }, [countdown]);

  // Reconstruct terrain when level changes
  useEffect(() => {
    levelRef.current = level;
    if (level) {
      terrainRef.current = reconstructTerrain(level.terrain, level.terrainStep, level.width);
      // Reset camera to tee position
      cameraRef.current = { x: 0, y: 0, targetX: 0, targetY: 0 };
    } else {
      terrainRef.current = null;
    }
  }, [level]);

  // Render loop
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let raf: number;
    const render = () => {
      // Update camera
      if (levelRef.current) {
        cameraRef.current = updateCamera(
          cameraRef.current,
          playersRef.current,
          levelRef.current.width
        );
      }

      renderFrame(
        ctx,
        playersRef.current,
        terrainRef.current,
        levelRef.current,
        cameraRef.current,
        holeRef.current,
        phaseRef.current,
        countdownRef.current
      );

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
      className="w-full h-full object-contain"
    />
  );
}
