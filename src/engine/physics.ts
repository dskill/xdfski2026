import { GRAVITY, BOUNCE_DAMPING, FRICTION, REST_THRESHOLD, BALL_RADIUS, HOLE_RADIUS } from '../core/constants';
import { getTerrainHeight, getTerrainNormal } from './terrain';
import type { Ball } from '../core/types';

export interface PhysicsResult {
  ball: Ball;
  sunk: boolean;
  atRest: boolean;
  outOfBounds: boolean;
}

export function stepBall(
  ball: Ball,
  heights: number[],
  holeX: number,
  holeY: number,
  levelWidth: number
): PhysicsResult {
  let { x, y, vx, vy } = ball;

  // Apply gravity
  vy += GRAVITY;

  // Move
  x += vx;
  y += vy;

  let sunk = false;
  let atRest = false;

  // Bounce off left/right edges
  if (x < BALL_RADIUS) {
    x = BALL_RADIUS;
    vx = Math.abs(vx) * BOUNCE_DAMPING;
  } else if (x >= levelWidth - BALL_RADIUS) {
    x = levelWidth - BALL_RADIUS - 1;
    vx = -Math.abs(vx) * BOUNCE_DAMPING;
  }

  // Bounce off top
  if (y < BALL_RADIUS) {
    y = BALL_RADIUS;
    vy = Math.abs(vy) * BOUNCE_DAMPING;
  }

  // Terrain collision
  const terrainY = getTerrainHeight(heights, x);
  if (y >= terrainY - BALL_RADIUS) {
    const { nx, ny } = getTerrainNormal(heights, x);

    // Place ball on surface
    y = terrainY - BALL_RADIUS;

    // Reflect velocity against normal
    const dot = vx * nx + vy * ny;
    if (dot > 0) {
      vx -= 2 * dot * nx;
      vy -= 2 * dot * ny;

      // Apply bounce damping
      vx *= BOUNCE_DAMPING;
      vy *= BOUNCE_DAMPING;
    }

    // Apply friction
    vx *= FRICTION;

    // Rest detection: on the ground with low horizontal speed
    // vy doesn't matter much here because gravity constantly adds to it
    if (Math.abs(vx) < REST_THRESHOLD && Math.abs(vy) < REST_THRESHOLD * 3) {
      vx = 0;
      vy = 0;
      atRest = true;
    }
  }

  // Kill tiny horizontal drift
  if (Math.abs(vx) < 0.05) vx = 0;
  // Snap to ground if very close and barely moving
  if (Math.abs(vx) < 0.1 && y >= terrainY - BALL_RADIUS - 2) {
    vx = 0;
    vy = 0;
    y = terrainY - BALL_RADIUS;
    atRest = true;
  }

  // Hole detection
  const distToHole = Math.sqrt((x - holeX) ** 2 + (y - (holeY - BALL_RADIUS)) ** 2);
  if (distToHole < HOLE_RADIUS) {
    const speed = Math.sqrt(vx * vx + vy * vy);
    if (speed < 10) {
      sunk = true;
      x = holeX;
      y = holeY - BALL_RADIUS;
      vx = 0;
      vy = 0;
    }
  }

  return { ball: { x, y, vx, vy }, sunk, atRest, outOfBounds: false };
}
