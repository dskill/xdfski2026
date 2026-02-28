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
  let outOfBounds = false;

  // Out of bounds (left/right)
  if (x < 0 || x >= levelWidth) {
    outOfBounds = true;
    return { ball: { x, y, vx: 0, vy: 0 }, sunk, atRest: true, outOfBounds };
  }

  // Terrain collision
  const terrainY = getTerrainHeight(heights, x);
  if (y >= terrainY - BALL_RADIUS) {
    // Get surface normal
    const { nx, ny } = getTerrainNormal(heights, x);

    // Place ball on surface
    y = terrainY - BALL_RADIUS;

    // Reflect velocity against normal
    const dot = vx * nx + vy * ny;
    if (dot > 0) {
      // Ball is moving into the surface
      vx -= 2 * dot * nx;
      vy -= 2 * dot * ny;

      // Apply bounce damping
      vx *= BOUNCE_DAMPING;
      vy *= BOUNCE_DAMPING;
    }

    // Apply friction to horizontal velocity when on ground
    vx *= FRICTION;

    // Check if at rest
    const speed = Math.sqrt(vx * vx + vy * vy);
    if (speed < REST_THRESHOLD) {
      vx = 0;
      vy = 0;
      atRest = true;
    }
  }

  // Hole detection
  const distToHole = Math.sqrt((x - holeX) ** 2 + (y - (holeY - BALL_RADIUS)) ** 2);
  if (distToHole < HOLE_RADIUS) {
    const speed = Math.sqrt(vx * vx + vy * vy);
    if (speed < 8) {
      // Slow enough to sink
      sunk = true;
      x = holeX;
      y = holeY - BALL_RADIUS;
      vx = 0;
      vy = 0;
    }
  }

  return { ball: { x, y, vx, vy }, sunk, atRest, outOfBounds };
}
