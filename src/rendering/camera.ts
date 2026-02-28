import { CANVAS_WIDTH, CANVAS_HEIGHT } from '../core/constants';
import type { PlayerState } from '../core/types';

export interface Camera {
  x: number;
  y: number;
  targetX: number;
  targetY: number;
}

export function createCamera(): Camera {
  return { x: 0, y: 0, targetX: 0, targetY: 0 };
}

export function updateCamera(
  camera: Camera,
  players: Record<string, PlayerState>,
  levelWidth: number
): Camera {
  const activePlayers = Object.values(players).filter(p => !p.sunk);
  if (activePlayers.length === 0) return camera;

  // Find the player with the most motion (or average of all)
  let focusX = 0;
  let focusY = 0;
  let movingPlayer: PlayerState | null = null;
  let maxSpeed = 0;

  for (const p of activePlayers) {
    const speed = Math.sqrt(p.ball.vx ** 2 + p.ball.vy ** 2);
    if (speed > maxSpeed) {
      maxSpeed = speed;
      movingPlayer = p;
    }
  }

  if (movingPlayer && maxSpeed > 0.5) {
    focusX = movingPlayer.ball.x;
    focusY = movingPlayer.ball.y;
  } else {
    // Average of all active balls
    for (const p of activePlayers) {
      focusX += p.ball.x;
      focusY += p.ball.y;
    }
    focusX /= activePlayers.length;
    focusY /= activePlayers.length;
  }

  // Target camera position (center focus on screen)
  const targetX = focusX - CANVAS_WIDTH / 2;
  const targetY = focusY - CANVAS_HEIGHT / 2;

  // Clamp
  const clampedTargetX = Math.max(0, Math.min(levelWidth - CANVAS_WIDTH, targetX));
  const clampedTargetY = Math.max(-200, Math.min(200, targetY));

  // Smooth lerp
  const lerp = 0.05;
  return {
    x: camera.x + (clampedTargetX - camera.x) * lerp,
    y: camera.y + (clampedTargetY - camera.y) * lerp,
    targetX: clampedTargetX,
    targetY: clampedTargetY,
  };
}
