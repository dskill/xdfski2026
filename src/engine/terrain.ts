import { LEVEL_WIDTH, CANVAS_HEIGHT, TERRAIN_MARGIN, HOLE_RADIUS } from '../core/constants';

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

export function generateTerrain(seed: number): TerrainData {
  const rng = mulberry32(seed);
  const width = LEVEL_WIDTH;
  const heights = new Float64Array(width);

  // Base height (distance from top — higher number = lower on screen)
  const baseY = CANVAS_HEIGHT * 0.65;

  // Generate layered sine waves for terrain
  const numLayers = 4 + Math.floor(rng() * 3);
  const layers: { amp: number; freq: number; phase: number }[] = [];
  for (let i = 0; i < numLayers; i++) {
    layers.push({
      amp: 20 + rng() * 80 * (1 / (i + 1)),
      freq: (0.002 + rng() * 0.008) * (i + 1),
      phase: rng() * Math.PI * 2,
    });
  }

  // Add a hill or valley feature
  const featureX = TERRAIN_MARGIN + rng() * (width - 2 * TERRAIN_MARGIN);
  const featureWidth = 200 + rng() * 400;
  const featureHeight = (rng() > 0.5 ? 1 : -1) * (40 + rng() * 80);

  for (let x = 0; x < width; x++) {
    let y = baseY;

    // Sum sine layers
    for (const layer of layers) {
      y += Math.sin(x * layer.freq + layer.phase) * layer.amp;
    }

    // Feature bump/valley
    const distToFeature = Math.abs(x - featureX);
    if (distToFeature < featureWidth) {
      const t = 1 - distToFeature / featureWidth;
      y -= featureHeight * t * t * (3 - 2 * t); // smoothstep
    }

    // Flatten tee area (left margin)
    if (x < TERRAIN_MARGIN) {
      const t = x / TERRAIN_MARGIN;
      const flatY = baseY + 20;
      y = flatY + (y - flatY) * t * t;
    }

    // Flatten hole area (right side)
    if (x > width - TERRAIN_MARGIN) {
      const t = (width - x) / TERRAIN_MARGIN;
      const flatY = baseY + 20;
      y = flatY + (y - flatY) * t * t;
    }

    // Clamp to reasonable range
    y = Math.max(CANVAS_HEIGHT * 0.3, Math.min(CANVAS_HEIGHT * 0.85, y));

    heights[x] = y;
  }

  const teeX = 100;
  const teeY = heights[teeX] - 1;

  const holeX = width - 120;
  // Create a small cup at the hole position
  for (let x = holeX - HOLE_RADIUS; x <= holeX + HOLE_RADIUS; x++) {
    if (x >= 0 && x < width) {
      const dist = Math.abs(x - holeX) / HOLE_RADIUS;
      heights[x] = heights[holeX] + (1 - dist * dist) * 4; // slight dip
    }
  }
  const holeY = heights[holeX];

  return {
    heights: Array.from(heights),
    teeX,
    teeY,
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
  // Normal is perpendicular to surface tangent, pointing "up" (negative y in screen coords)
  const len = Math.sqrt(dx * dx + dy * dy);
  return { nx: -dy / len, ny: -dx / len };
}
