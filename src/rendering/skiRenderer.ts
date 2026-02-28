import { CANVAS_WIDTH, CANVAS_HEIGHT } from '../core/constants';
import { drawSprite, loadSprite } from './spriteRenderer';

export interface SkiPlayer {
  id: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  alive: boolean;
  distance: number;
  wipeoutTimer: number;
  name: string;
  color: string;
  spriteUrl: string | null;
}

export interface SkiObstacle {
  type: 'tree' | 'rock' | 'jump';
  x: number;
  y: number;
}

export interface SkiState {
  players: Record<string, SkiPlayer>;
  obstacles: SkiObstacle[];
  yeti: { x: number; y: number } | null;
  cameraY: number;
}

// Procedural snow dots (fixed seed for stability)
const snowDots: { x: number; y: number; size: number }[] = [];
for (let i = 0; i < 200; i++) {
  snowDots.push({
    x: ((i * 7919 + 42) % CANVAS_WIDTH),
    y: ((i * 6271 + 13) % 2000), // tiling pattern over 2000px
    size: (i % 3) + 1,
  });
}

export function renderSkiFrame(
  ctx: CanvasRenderingContext2D,
  state: SkiState | null,
  myPlayerId: string | null,
) {
  const w = CANVAS_WIDTH;
  const h = CANVAS_HEIGHT;
  ctx.clearRect(0, 0, w, h);

  if (!state) {
    // Waiting screen
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, '#87CEEB');
    grad.addColorStop(1, '#E8F4FD');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#333';
    ctx.font = 'bold 48px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Ski Mode', w / 2, h / 2);
    return;
  }

  const { players, obstacles, yeti, cameraY } = state;

  // ── Snow background ──
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, '#87CEEB'); // sky blue at top
  grad.addColorStop(0.15, '#B0D4E8');
  grad.addColorStop(0.2, '#E8F4FD'); // snow white
  grad.addColorStop(1, '#F0F8FF');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Snow texture dots (parallax with camera)
  ctx.fillStyle = 'rgba(200, 210, 220, 0.4)';
  for (const dot of snowDots) {
    const screenY = ((dot.y - cameraY * 0.3) % 2000 + 2000) % 2000;
    if (screenY >= 0 && screenY < h) {
      ctx.fillRect(dot.x, screenY, dot.size, dot.size);
    }
  }

  // ── Trail marks (subtle ski tracks) ──
  ctx.strokeStyle = 'rgba(180, 200, 220, 0.3)';
  ctx.lineWidth = 2;

  // ── Obstacles ──
  for (const obs of obstacles) {
    const screenX = obs.x;
    const screenY = obs.y - cameraY;

    if (screenY < -50 || screenY > h + 50) continue;

    if (obs.type === 'tree') {
      drawTree(ctx, screenX, screenY);
    } else if (obs.type === 'rock') {
      drawRock(ctx, screenX, screenY);
    } else if (obs.type === 'jump') {
      drawJump(ctx, screenX, screenY);
    }
  }

  // ── Players ──
  const playerList = Object.values(players);
  for (const player of playerList) {
    const screenX = player.x;
    const screenY = player.y - cameraY;

    if (screenY < -100 || screenY > h + 100) continue;

    if (!player.alive) {
      // Dead marker
      ctx.fillStyle = 'rgba(255, 0, 0, 0.3)';
      ctx.font = 'bold 20px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('X', screenX, screenY);
      continue;
    }

    // Wipeout tumble effect
    if (player.wipeoutTimer > 0) {
      ctx.save();
      ctx.translate(screenX, screenY);
      ctx.rotate((player.wipeoutTimer * 0.3));
      drawSkier(ctx, 0, 0, player, true);
      ctx.restore();
    } else {
      drawSkier(ctx, screenX, screenY, player, false);
    }

    // Name tag
    ctx.fillStyle = '#000';
    ctx.font = 'bold 14px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(player.name, screenX, screenY - 16);
  }

  // ── Yeti ──
  if (yeti) {
    const yetiScreenX = yeti.x;
    const yetiScreenY = yeti.y - cameraY;
    if (yetiScreenY > -100 && yetiScreenY < h + 100) {
      drawYeti(ctx, yetiScreenX, yetiScreenY);
    }
  }

  // ── HUD ──
  // Distance display (top left)
  const allPlayers = playerList;
  const maxDistance = Math.max(...allPlayers.map(p => p.distance), 0);

  ctx.fillStyle = 'rgba(0, 0, 0, 0.6)';
  ctx.fillRect(12, 12, 200, 50);
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 28px sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(`${Math.floor(maxDistance)}m`, 24, 48);

  // Alive count (top right)
  const aliveCount = playerList.filter(p => p.alive).length;
  ctx.fillStyle = 'rgba(0, 0, 0, 0.6)';
  ctx.fillRect(w - 212, 12, 200, 50);
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 24px sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText(`${aliveCount} alive`, w - 24, 46);

  // Mini scoreboard (top right, below alive count)
  const sorted = [...playerList].sort((a, b) => b.distance - a.distance);
  ctx.textAlign = 'right';
  ctx.font = '16px sans-serif';
  for (let i = 0; i < Math.min(sorted.length, 6); i++) {
    const p = sorted[i];
    const yPos = 82 + i * 24;
    ctx.fillStyle = 'rgba(0, 0, 0, 0.4)';
    ctx.fillRect(w - 250, yPos - 16, 238, 22);
    ctx.fillStyle = p.color;
    ctx.fillText(
      `${p.name}: ${Math.floor(p.distance)}m${!p.alive ? ' (OUT)' : ''}`,
      w - 24,
      yPos,
    );
  }

  // ── Eliminated overlay for spectating player ──
  if (myPlayerId) {
    const me = players[myPlayerId];
    if (me && !me.alive) {
      ctx.fillStyle = 'rgba(0, 0, 0, 0.5)';
      ctx.fillRect(0, h / 2 - 60, w, 120);
      ctx.fillStyle = '#FF6B6B';
      ctx.font = 'bold 48px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('WIPED OUT', w / 2, h / 2);
      ctx.fillStyle = '#fff';
      ctx.font = '24px sans-serif';
      ctx.fillText(`Distance: ${Math.floor(me.distance)}m`, w / 2, h / 2 + 40);
    }
  }
}

function drawSkier(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  player: SkiPlayer,
  _wiped: boolean,
) {
  // Try sprite first
  if (player.spriteUrl) {
    const img = loadSprite(player.spriteUrl);
    if (img) {
      // Determine frame: 0=straight, 1=left, 2=right (higher threshold = more time facing straight)
      let frame = 0;
      if (player.vx < -3) frame = 1;
      else if (player.vx > 3) frame = 2;
      drawSprite(ctx, player.spriteUrl, x, y, frame, 0.175, false);
      return;
    }
  }

  // Fallback: simple skier shape (half size)
  const color = player.color;
  const s = 0.5; // scale factor

  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);

  // Body
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(0, -12, 6, 0, Math.PI * 2);
  ctx.fill();

  // Torso
  ctx.fillRect(-3, -6, 6, 10);

  // Skis
  ctx.fillStyle = '#444';
  const skew = player.vx * 0.5;
  ctx.fillRect(-8 + skew, 4, 16, 3);

  // Poles (lines)
  ctx.strokeStyle = '#666';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(-3, -2);
  ctx.lineTo(-12, 6);
  ctx.moveTo(3, -2);
  ctx.lineTo(12, 6);
  ctx.stroke();

  // Eyes
  ctx.fillStyle = '#000';
  ctx.fillRect(-3, -14, 2, 2);
  ctx.fillRect(1, -14, 2, 2);

  ctx.restore();
}

function drawTree(ctx: CanvasRenderingContext2D, x: number, y: number) {
  const s = 3; // 3x scale

  // Shadow
  ctx.fillStyle = 'rgba(0, 0, 0, 0.15)';
  ctx.beginPath();
  ctx.ellipse(x + 3 * s, y + 2 * s, 14 * s, 6 * s, 0, 0, Math.PI * 2);
  ctx.fill();

  // Trunk
  ctx.fillStyle = '#8B4513';
  ctx.fillRect(x - 3 * s, y - 5 * s, 6 * s, 12 * s);

  // Canopy (two triangles for depth)
  ctx.fillStyle = '#228B22';
  ctx.beginPath();
  ctx.moveTo(x, y - 30 * s);
  ctx.lineTo(x - 14 * s, y - 5 * s);
  ctx.lineTo(x + 14 * s, y - 5 * s);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#2E8B57';
  ctx.beginPath();
  ctx.moveTo(x, y - 22 * s);
  ctx.lineTo(x - 11 * s, y - 2 * s);
  ctx.lineTo(x + 11 * s, y - 2 * s);
  ctx.closePath();
  ctx.fill();

  // Snow on top
  ctx.fillStyle = 'rgba(255, 255, 255, 0.7)';
  ctx.beginPath();
  ctx.moveTo(x, y - 30 * s);
  ctx.lineTo(x - 5 * s, y - 24 * s);
  ctx.lineTo(x + 5 * s, y - 24 * s);
  ctx.closePath();
  ctx.fill();
}

function drawRock(ctx: CanvasRenderingContext2D, x: number, y: number) {
  // Shadow
  ctx.fillStyle = 'rgba(0, 0, 0, 0.15)';
  ctx.beginPath();
  ctx.ellipse(x + 2, y + 2, 14, 7, 0, 0, Math.PI * 2);
  ctx.fill();

  // Rock body
  ctx.fillStyle = '#808080';
  ctx.beginPath();
  ctx.moveTo(x - 12, y + 3);
  ctx.lineTo(x - 8, y - 8);
  ctx.lineTo(x + 2, y - 11);
  ctx.lineTo(x + 11, y - 5);
  ctx.lineTo(x + 12, y + 4);
  ctx.closePath();
  ctx.fill();

  // Highlight
  ctx.fillStyle = 'rgba(255, 255, 255, 0.3)';
  ctx.beginPath();
  ctx.moveTo(x - 5, y - 6);
  ctx.lineTo(x + 2, y - 10);
  ctx.lineTo(x + 7, y - 5);
  ctx.lineTo(x - 1, y - 3);
  ctx.closePath();
  ctx.fill();
}

function drawJump(ctx: CanvasRenderingContext2D, x: number, y: number) {
  // Shadow
  ctx.fillStyle = 'rgba(0, 0, 0, 0.1)';
  ctx.beginPath();
  ctx.ellipse(x, y + 5, 22, 8, 0, 0, Math.PI * 2);
  ctx.fill();

  // Ramp body (trapezoid)
  ctx.fillStyle = '#D2B48C';
  ctx.beginPath();
  ctx.moveTo(x - 20, y + 5);
  ctx.lineTo(x - 12, y - 8);
  ctx.lineTo(x + 12, y - 8);
  ctx.lineTo(x + 20, y + 5);
  ctx.closePath();
  ctx.fill();

  // Ramp top surface
  ctx.fillStyle = '#F5DEB3';
  ctx.beginPath();
  ctx.moveTo(x - 12, y - 8);
  ctx.lineTo(x + 12, y - 8);
  ctx.lineTo(x + 14, y - 5);
  ctx.lineTo(x - 10, y - 5);
  ctx.closePath();
  ctx.fill();

  // Arrow indicator
  ctx.fillStyle = '#FFD700';
  ctx.font = 'bold 14px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('^', x, y - 12);
}

function drawYeti(ctx: CanvasRenderingContext2D, x: number, y: number) {
  // Shadow
  ctx.fillStyle = 'rgba(0, 0, 0, 0.2)';
  ctx.beginPath();
  ctx.ellipse(x, y + 35, 25, 10, 0, 0, Math.PI * 2);
  ctx.fill();

  // Body (big white/gray oval)
  ctx.fillStyle = '#D0D0D0';
  ctx.beginPath();
  ctx.ellipse(x, y, 25, 35, 0, 0, Math.PI * 2);
  ctx.fill();

  // Fur texture
  ctx.fillStyle = '#E8E8E8';
  ctx.beginPath();
  ctx.ellipse(x, y - 5, 20, 28, 0, 0, Math.PI * 2);
  ctx.fill();

  // Head
  ctx.fillStyle = '#C8C8C8';
  ctx.beginPath();
  ctx.arc(x, y - 35, 18, 0, Math.PI * 2);
  ctx.fill();

  // Face
  ctx.fillStyle = '#E0E0E0';
  ctx.beginPath();
  ctx.arc(x, y - 32, 12, 0, Math.PI * 2);
  ctx.fill();

  // Red eyes
  ctx.fillStyle = '#FF0000';
  ctx.beginPath();
  ctx.arc(x - 6, y - 38, 3, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(x + 6, y - 38, 3, 0, Math.PI * 2);
  ctx.fill();

  // Eye glow
  ctx.fillStyle = '#FF4444';
  ctx.beginPath();
  ctx.arc(x - 6, y - 38, 1.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(x + 6, y - 38, 1.5, 0, Math.PI * 2);
  ctx.fill();

  // Mouth
  ctx.strokeStyle = '#666';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(x, y - 28, 6, 0.2, Math.PI - 0.2);
  ctx.stroke();

  // Arms
  ctx.fillStyle = '#C8C8C8';
  // Left arm
  ctx.beginPath();
  ctx.ellipse(x - 28, y - 5, 8, 18, -0.3, 0, Math.PI * 2);
  ctx.fill();
  // Right arm
  ctx.beginPath();
  ctx.ellipse(x + 28, y - 5, 8, 18, 0.3, 0, Math.PI * 2);
  ctx.fill();

  // Claws
  ctx.fillStyle = '#444';
  for (let i = -1; i <= 1; i++) {
    ctx.beginPath();
    ctx.arc(x - 32 + i * 4, y + 10, 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(x + 32 + i * 4, y + 10, 2, 0, Math.PI * 2);
    ctx.fill();
  }

  // Label
  ctx.fillStyle = '#FF0000';
  ctx.font = 'bold 16px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('YETI', x, y - 58);
}
