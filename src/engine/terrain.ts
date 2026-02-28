import { LEVEL_WIDTH, CANVAS_HEIGHT, TERRAIN_PADDING, HOLE_RADIUS } from '../core/constants';

// Seeded PRNG (mulberry32)
function mulberry32(seed: number) {
  return function () {
    let t = (seed += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface TerrainData {
  heights: number[];
  teeX: number;
  teeY: number;
  holeX: number;
  holeY: number;
  width: number;
}

/**
 * Desert-Golf-style polygon terrain.
 * Generates 6-12 random vertices across the level width,
 * then linearly interpolates between them for a jagged, angular look.
 */
export function generateTerrain(seed: number): TerrainData {
  const rng = mulberry32(seed);
  const width = LEVEL_WIDTH;
  const heights = new Float64Array(width);

  // Y range for terrain vertices (screen coordinates, higher = lower on screen)
  const minY = CANVAS_HEIGHT * 0.4;
  const maxY = CANVAS_HEIGHT * 0.85;

  // Generate polygon vertices
  const numVerts = 6 + Math.floor(rng() * 7); // 6–12 vertices
  const verts: { x: number; y: number }[] = [];

  // First vertex — left edge, relatively flat for the tee
  const teeY = minY + (maxY - minY) * (0.4 + rng() * 0.3);
  verts.push({ x: 0, y: teeY });

  // Interior vertices — spread across the level
  for (let i = 1; i < numVerts - 1; i++) {
    const t = i / (numVerts - 1);
    const x = t * width;
    const y = minY + rng() * (maxY - minY);
    verts.push({ x, y });
  }

  // Last vertex — right edge, for the hole
  const holeEndY = minY + (maxY - minY) * (0.4 + rng() * 0.3);
  verts.push({ x: width - 1, y: holeEndY });

  // Sort by x (should already be sorted, but just in case)
  verts.sort((a, b) => a.x - b.x);

  // Linear interpolation between vertices → polygon terrain
  let vi = 0;
  for (let x = 0; x < width; x++) {
    while (vi < verts.length - 2 && x >= verts[vi + 1].x) vi++;
    const v0 = verts[vi];
    const v1 = verts[vi + 1];
    const t = v1.x === v0.x ? 0 : (x - v0.x) / (v1.x - v0.x);
    heights[x] = v0.y + (v1.y - v0.y) * t;
  }

  // Tee position — flat area on the left
  const teeX = TERRAIN_PADDING;
  // Flatten a small zone around the tee
  const flatTeeY = heights[teeX];
  for (let x = Math.max(0, teeX - 30); x <= Math.min(width - 1, teeX + 30); x++) {
    heights[x] = flatTeeY;
  }

  // Hole position — flat area on the right
  const holeX = width - TERRAIN_PADDING;
  const flatHoleY = heights[holeX];
  for (let x = Math.max(0, holeX - 30); x <= Math.min(width - 1, holeX + 30); x++) {
    heights[x] = flatHoleY;
  }

  // Cut a small cup at the hole
  for (let x = holeX - HOLE_RADIUS; x <= holeX + HOLE_RADIUS; x++) {
    if (x >= 0 && x < width) {
      const dist = Math.abs(x - holeX) / HOLE_RADIUS;
      heights[x] = flatHoleY + (1 - dist * dist) * 5;
    }
  }
  const holeY = heights[holeX];

  return {
    heights: Array.from(heights),
    teeX,
    teeY: heights[teeX] - 1,
    holeX,
    holeY,
    width,
  };
}

// Get terrain height at any x position (with interpolation)
export function getTerrainHeight(heights: number[], x: number): number {
  if (x <= 0) return heights[0];
  if (x >= heights.length - 1) return heights[heights.length - 1];
  const ix = Math.floor(x);
  const frac = x - ix;
  return heights[ix] * (1 - frac) + heights[ix + 1] * frac;
}

// Get terrain surface normal at x
export function getTerrainNormal(heights: number[], x: number): { nx: number; ny: number } {
  const x0 = Math.max(0, Math.floor(x) - 1);
  const x1 = Math.min(heights.length - 1, Math.floor(x) + 1);
  const dy = heights[x1] - heights[x0];
  const dx = x1 - x0;
  const len = Math.sqrt(dx * dx + dy * dy);
  return { nx: -dy / len, ny: -dx / len };
}
