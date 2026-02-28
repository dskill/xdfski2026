import { CANVAS_WIDTH, CANVAS_HEIGHT, BALL_RADIUS, HOLE_RADIUS } from '../core/constants';
import type { PlayerState, Level } from '../core/types';
import type { Camera } from './camera';
import { drawSprite, getSpriteFrame } from './spriteRenderer';

// Reconstruct full terrain from downsampled data
export function reconstructTerrain(
  downsampled: number[],
  step: number,
  width: number
): number[] {
  const heights = new Array(width);
  for (let i = 0; i < width; i++) {
    const idx = i / step;
    const lo = Math.floor(idx);
    const hi = Math.min(lo + 1, downsampled.length - 1);
    const frac = idx - lo;
    heights[i] = downsampled[lo] * (1 - frac) + downsampled[hi] * frac;
  }
  return heights;
}

export function renderFrame(
  ctx: CanvasRenderingContext2D,
  players: Record<string, PlayerState>,
  terrain: number[] | null,
  level: { holeX: number; holeY: number; teeX: number; teeY: number; width: number } | null,
  camera: Camera,
  holeNumber: number,
  phase: string,
  countdown: number
) {
  const w = CANVAS_WIDTH;
  const h = CANVAS_HEIGHT;
  ctx.clearRect(0, 0, w, h);

  // ── Sky gradient ──
  const skyGrad = ctx.createLinearGradient(0, 0, 0, h);
  skyGrad.addColorStop(0, '#1a0a2e');
  skyGrad.addColorStop(0.3, '#2d1b69');
  skyGrad.addColorStop(0.5, '#e8743b');
  skyGrad.addColorStop(0.65, '#f4a460');
  skyGrad.addColorStop(1, '#deb887');
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, w, h);

  // ── Stars (only in top portion) ──
  ctx.fillStyle = 'rgba(255, 255, 255, 0.6)';
  const starSeed = 42;
  for (let i = 0; i < 60; i++) {
    const sx = ((starSeed * (i + 1) * 7919) % w);
    const sy = ((starSeed * (i + 1) * 6271) % (h * 0.35));
    const size = ((i * 3) % 3) + 1;
    ctx.fillRect(sx, sy, size, size);
  }

  if (!terrain || !level) return;

  const cx = Math.round(camera.x);
  const cy = Math.round(camera.y);

  // ── Terrain ──
  ctx.beginPath();
  ctx.moveTo(0, h);

  const startX = Math.max(0, cx);
  const endX = Math.min(level.width, cx + w);

  for (let x = startX; x < endX; x++) {
    const screenX = x - cx;
    const screenY = terrain[x] - cy;
    if (x === startX) {
      ctx.moveTo(screenX, screenY);
    } else {
      ctx.lineTo(screenX, screenY);
    }
  }

  // Close terrain shape
  ctx.lineTo(endX - cx, h);
  ctx.lineTo(startX - cx, h);
  ctx.closePath();

  // Desert terrain fill
  const terrainGrad = ctx.createLinearGradient(0, h * 0.5, 0, h);
  terrainGrad.addColorStop(0, '#c4955a');
  terrainGrad.addColorStop(0.3, '#a0794b');
  terrainGrad.addColorStop(1, '#6b4c2a');
  ctx.fillStyle = terrainGrad;
  ctx.fill();

  // Terrain outline
  ctx.strokeStyle = '#8b6914';
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (let x = startX; x < endX; x++) {
    const screenX = x - cx;
    const screenY = terrain[x] - cy;
    if (x === startX) ctx.moveTo(screenX, screenY);
    else ctx.lineTo(screenX, screenY);
  }
  ctx.stroke();

  // ── Cacti decorations ──
  for (let i = 0; i < level.width; i += 300) {
    const cactusX = i + ((i * 137) % 200);
    if (cactusX < startX || cactusX >= endX || cactusX >= terrain.length) continue;
    const cactusY = terrain[cactusX] - cy;
    const sx = cactusX - cx;
    drawCactus(ctx, sx, cactusY);
  }

  // ── Hole + Flag ──
  const holeScreenX = level.holeX - cx;
  const holeScreenY = level.holeY - cy;

  // Hole cup
  ctx.fillStyle = '#1a1a1a';
  ctx.beginPath();
  ctx.ellipse(holeScreenX, holeScreenY, HOLE_RADIUS, 5, 0, 0, Math.PI * 2);
  ctx.fill();

  // Flag pole
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(holeScreenX, holeScreenY);
  ctx.lineTo(holeScreenX, holeScreenY - 60);
  ctx.stroke();

  // Flag
  ctx.fillStyle = '#ff4444';
  ctx.beginPath();
  ctx.moveTo(holeScreenX, holeScreenY - 60);
  ctx.lineTo(holeScreenX + 25, holeScreenY - 50);
  ctx.lineTo(holeScreenX, holeScreenY - 40);
  ctx.closePath();
  ctx.fill();

  // ── Tee marker ──
  const teeScreenX = level.teeX - cx;
  const teeScreenY = terrain[level.teeX] - cy;
  ctx.fillStyle = '#ffffff44';
  ctx.fillRect(teeScreenX - 15, teeScreenY - 2, 30, 4);

  // ── Players + Balls ──
  const playerList = Object.values(players);
  for (const player of playerList) {
    const bx = player.ball.x - cx;
    const by = player.ball.y - cy;

    if (player.sunk) continue;

    // Sprite or fallback
    if (player.spriteUrl) {
      const frame = getSpriteFrame(player.ball.vx, player.ball.vy, player.atRest);
      const flipX = player.ball.vx < 0;
      drawSprite(ctx, player.spriteUrl, bx, by - BALL_RADIUS, frame, 0.5, flipX);
    } else {
      // Fallback: colored character
      drawFallbackCharacter(ctx, bx, by - BALL_RADIUS - 20, player.color);
    }

    // Ball
    ctx.beginPath();
    ctx.arc(bx, by, BALL_RADIUS, 0, Math.PI * 2);
    ctx.fillStyle = player.color;
    ctx.fill();
    ctx.strokeStyle = '#00000066';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Name tag
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(player.name, bx, by - BALL_RADIUS - 28);

    // Shot count
    ctx.fillStyle = '#ffffff99';
    ctx.font = '10px sans-serif';
    ctx.fillText(`${player.shotCount}`, bx, by - BALL_RADIUS - 16);
  }

  // ── HUD ──
  // Hole number
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 24px sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(`Hole ${holeNumber}`, 20, 40);

  // Mini scoreboard (top right)
  const sorted = [...playerList].sort((a, b) => {
    const aTotal = a.scores?.reduce((s, v) => s + v, 0) ?? 0;
    const bTotal = b.scores?.reduce((s, v) => s + v, 0) ?? 0;
    return aTotal - bTotal;
  });

  ctx.textAlign = 'right';
  ctx.font = '14px sans-serif';
  for (let i = 0; i < Math.min(sorted.length, 5); i++) {
    const p = sorted[i];
    const total = p.scores?.reduce((s, v) => s + v, 0) ?? 0;
    ctx.fillStyle = p.color;
    ctx.fillText(`${p.name}: ${total}${p.sunk ? ' (in!)' : ''}`, w - 20, 30 + i * 22);
  }

  ctx.textAlign = 'left';
}

function drawCactus(ctx: CanvasRenderingContext2D, x: number, y: number) {
  ctx.fillStyle = '#2d5a1e';
  // Main body
  ctx.fillRect(x - 4, y - 30, 8, 30);
  // Left arm
  ctx.fillRect(x - 12, y - 22, 8, 5);
  ctx.fillRect(x - 12, y - 28, 5, 11);
  // Right arm
  ctx.fillRect(x + 4, y - 18, 8, 5);
  ctx.fillRect(x + 7, y - 24, 5, 11);
}

function drawFallbackCharacter(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  color: string
) {
  // Simple stick figure / geometric character
  ctx.fillStyle = color;
  // Head
  ctx.beginPath();
  ctx.arc(x, y - 8, 6, 0, Math.PI * 2);
  ctx.fill();
  // Body
  ctx.fillRect(x - 3, y - 2, 6, 10);
  // Eyes
  ctx.fillStyle = '#000000';
  ctx.fillRect(x - 3, y - 10, 2, 2);
  ctx.fillRect(x + 1, y - 10, 2, 2);
}
