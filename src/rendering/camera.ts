// No-op camera — whole level fits on screen
export interface Camera {
  x: number;
  y: number;
  targetX: number;
  targetY: number;
}

export function createCamera(): Camera {
  return { x: 0, y: 0, targetX: 0, targetY: 0 };
}

export function updateCamera(): Camera {
  return { x: 0, y: 0, targetX: 0, targetY: 0 };
}
