import { CANVAS_WIDTH, CANVAS_HEIGHT, BALL_RADIUS, HOLE_RADIUS } from '../core/constants';
import type { PlayerState } from '../core/types';
import type { Camera } from './camera';
import { drawSprite, getSpriteFrame } from './spriteRenderer';

// Standing position tracking: sprite stays where player shot from, warps when ball rests
const standingPositions = new Map<string, { x: number; y: number }>();
const previousAtRest = new Map<string, boolean>();
let lastHoleNumber = -1;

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
  _camera: Camera,
  holeNumber: number,
  phase: string,
  _countdown: number
) {
  const w = CANVAS_WIDTH;
  const h = CANVAS_HEIGHT;
  ctx.clearRect(0, 0, w, h);

  // ── Sky gradient (desert sunset) ──
  const skyGrad = ctx.createLinearGradient(0, 0, 0, h);
  skyGrad.addColorStop(0, '#1a0a2e');
  skyGrad.addColorStop(0.25, '#2d1b69');
  skyGrad.addColorStop(0.45, '#e8743b');
  skyGrad.addColorStop(0.6, '#f4a460');
  skyGrad.addColorStop(1, '#deb887');
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, w, h);

  // ── Stars ──
  ctx.fillStyle = 'rgba(255, 255, 255, 0.6)';
  for (let i = 0; i < 50; i++) {
    const sx = ((42 * (i + 1) * 7919) % w);
    const sy = ((42 * (i + 1) * 6271) % (h * 0.3));
    const size = ((i * 3) % 3) + 1;
    ctx.fillRect(sx, sy, size, size);
  }

  if (!terrain || !level) return;

  // ── Terrain (polygon fill) ──
  ctx.beginPath();
  ctx.moveTo(0, terrain[0]);
  for (let x = 1; x < level.width; x += 2) {
    ctx.lineTo(x, terrain[x]);
  }
  ctx.lineTo(level.width - 1, terrain[level.width - 1]);
  ctx.lineTo(level.width - 1, h);
  ctx.lineTo(0, h);
  ctx.closePath();

  // Solid desert fill
  const terrainGrad = ctx.createLinearGradient(0, h * 0.4, 0, h);
  terrainGrad.addColorStop(0, '#c4955a');
  terrainGrad.addColorStop(0.4, '#a0794b');
  terrainGrad.addColorStop(1, '#6b4c2a');
  ctx.fillStyle = terrainGrad;
  ctx.fill();

  // Terrain edge line
  ctx.beginPath();
  ctx.moveTo(0, terrain[0]);
  for (let x = 1; x < level.width; x += 2) {
    ctx.lineTo(x, terrain[x]);
  }
  ctx.strokeStyle = '#8b6914';
  ctx.lineWidth = 3;
  ctx.stroke();

  // ── Hole ──
  const hx = level.holeX;
  const hy = level.holeY;

  // Cup
  ctx.fillStyle = '#1a1a1a';
  ctx.beginPath();
  ctx.ellipse(hx, hy, HOLE_RADIUS, 6, 0, 0, Math.PI * 2);
  ctx.fill();

  // Flag pole
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(hx, hy);
  ctx.lineTo(hx, hy - 70);
  ctx.stroke();

  // Flag
  ctx.fillStyle = '#ff4444';
  ctx.beginPath();
  ctx.moveTo(hx, hy - 70);
  ctx.lineTo(hx + 30, hy - 58);
  ctx.lineTo(hx, hy - 46);
  ctx.closePath();
  ctx.fill();

  // ── Tee marker ──
  const tx = level.teeX;
  const ty = terrain[tx];
  ctx.fillStyle = 'rgba(255, 255, 255, 0.3)';
  ctx.fillRect(tx - 20, ty - 2, 40, 4);

  // ── Players + Balls ──
  const playerList = Object.values(players);

  // Reset standing positions on new hole
  if (holeNumber !== lastHoleNumber) {
    standingPositions.clear();
    previousAtRest.clear();
    lastHoleNumber = holeNumber;
  }

  // Prune maps for departed players
  const activeIds = new Set(playerList.map(p => p.id));
  for (const id of standingPositions.keys()) {
    if (!activeIds.has(id)) {
      standingPositions.delete(id);
      previousAtRest.delete(id);
    }
  }

  for (const player of playerList) {
    if (player.sunk) continue;

    const bx = player.ball.x;
    const by = player.ball.y;
    const pid = player.id;

    // Initialize standing position if first seen
    if (!standingPositions.has(pid)) {
      standingPositions.set(pid, { x: bx, y: by });
      previousAtRest.set(pid, player.atRest);
    }

    // When atRest transitions false→true, warp standing position to ball
    const wasAtRest = previousAtRest.get(pid) ?? true;
    if (player.atRest && !wasAtRest) {
      standingPositions.set(pid, { x: bx, y: by });
    }
    previousAtRest.set(pid, player.atRest);

    const sp = standingPositions.get(pid)!;
    const spriteX = sp.x;
    const spriteY = sp.y;

    // Sprite or fallback character (drawn at standing position)
    if (player.spriteUrl) {
      const frame = getSpriteFrame(player.ball.vx, player.ball.vy, player.atRest);
      const flipX = player.ball.vx < 0;
      drawSprite(ctx, player.spriteUrl, spriteX, spriteY - BALL_RADIUS, frame, 0.25, flipX);
    } else {
      drawFallbackCharacter(ctx, spriteX, spriteY - BALL_RADIUS - 10, player.color);
    }

    // Ball (drawn at actual physics position)
    ctx.beginPath();
    ctx.arc(bx, by, BALL_RADIUS, 0, Math.PI * 2);
    ctx.fillStyle = player.color;
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.4)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Name tag (at standing position)
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 14px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(player.name, spriteX, spriteY - BALL_RADIUS - 22);

    // Stroke count (at standing position)
    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    ctx.font = '11px sans-serif';
    ctx.fillText(`${player.shotCount}`, spriteX, spriteY - BALL_RADIUS - 10);
  }

  // ── HUD ──
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 28px sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(`Hole ${holeNumber}`, 24, 44);

  // Scoreboard (top right)
  const sorted = [...playerList].sort((a, b) => {
    const aTotal = a.scores?.reduce((s, v) => s + v, 0) ?? 0;
    const bTotal = b.scores?.reduce((s, v) => s + v, 0) ?? 0;
    return aTotal - bTotal;
  });

  ctx.textAlign = 'right';
  ctx.font = '16px sans-serif';
  for (let i = 0; i < Math.min(sorted.length, 6); i++) {
    const p = sorted[i];
    const total = p.scores?.reduce((s, v) => s + v, 0) ?? 0;
    ctx.fillStyle = p.color;
    ctx.fillText(
      `${p.name}: ${total}${p.sunk ? ' (in!)' : ''}`,
      w - 24,
      34 + i * 24
    );
  }

  ctx.textAlign = 'left';
}

function drawFallbackCharacter(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  color: string
) {
  ctx.fillStyle = color;
  // Head
  ctx.beginPath();
  ctx.arc(x, y - 4, 3.5, 0, Math.PI * 2);
  ctx.fill();
  // Body
  ctx.fillRect(x - 1.5, y - 0.5, 3, 6);
  // Eyes
  ctx.fillStyle = '#000000';
  ctx.fillRect(x - 1.5, y - 5, 1, 1);
  ctx.fillRect(x + 0.5, y - 5, 1, 1);
}
