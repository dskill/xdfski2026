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
  trickTimer: number;
  score: number;
  name: string;
  color: string;
  spriteUrl: string | null;
  aimDx: number;
  aimDy: number;
}

export interface SkiObstacle {
  type: 'tree' | 'rock' | 'jump' | 'food';
  x: number;
  y: number;
  w: number;
  h: number;
  subtype?: string;
}

export interface SkiSnowball {
  x: number;
  y: number;
  ownerId: string;
}

export interface SkiState {
  players: Record<string, SkiPlayer>;
  obstacles: SkiObstacle[];
  snowballs: SkiSnowball[];
  yeti: { x: number; y: number } | null;
  cameraY: number;
  timeRemaining: number;
}

// ── Particle System (screen-space) ──
interface Particle {
  x: number;  // screen X
  y: number;  // screen Y
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
}

const particles: Particle[] = [];

function spawnParticles(screenX: number, screenY: number, colors: string[], count: number) {
  for (let i = 0; i < count; i++) {
    const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.5;
    const speed = 2 + Math.random() * 5;
    particles.push({
      x: screenX,
      y: screenY,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 3,
      life: 18 + Math.random() * 14,
      maxLife: 32,
      size: 2 + Math.random() * 4,
      color: colors[Math.floor(Math.random() * colors.length)],
    });
  }
}

function updateAndDrawParticles(ctx: CanvasRenderingContext2D) {
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.x += p.vx;
    p.y += p.vy;
    p.vy += 0.18; // gravity
    p.vx *= 0.98; // drag
    p.life--;
    if (p.life <= 0) {
      particles.splice(i, 1);
      continue;
    }
    const alpha = p.life / p.maxLife;
    ctx.globalAlpha = alpha;
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.size * alpha, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

// Track previous trickTimer per player to detect transitions inside the render loop
const prevTrick: Record<string, number> = {};
const prevWipeout: Record<string, number> = {};
const prevScore: Record<string, number> = {};

// Track previous snowball positions for impact particles
let prevSnowballCount = 0;

// Retro font
const RETRO_FONT = "'Press Start 2P', monospace";

// ── Floating Score Popups ──
interface ScorePopup {
  x: number;      // world X
  y: number;      // world Y at spawn
  text: string;
  color: string;
  life: number;
  maxLife: number;
}

const scorePopups: ScorePopup[] = [];

function spawnScorePopup(worldX: number, worldY: number, delta: number) {
  const text = delta > 0 ? `+${delta}` : `${delta}`;
  const color = delta > 0 ? '#00FF00' : '#FF4444';
  scorePopups.push({ x: worldX, y: worldY, text, color, life: 50, maxLife: 50 });
}

function updateAndDrawScorePopups(ctx: CanvasRenderingContext2D, cameraY: number) {
  for (let i = scorePopups.length - 1; i >= 0; i--) {
    const p = scorePopups[i];
    p.life--;
    if (p.life <= 0) {
      scorePopups.splice(i, 1);
      continue;
    }
    const progress = 1 - p.life / p.maxLife;
    const screenX = p.x;
    const screenY = p.y - cameraY - progress * 60; // float upward
    const alpha = p.life / p.maxLife;

    ctx.globalAlpha = alpha;
    ctx.font = `bold 20px ${RETRO_FONT}`;
    ctx.textAlign = 'center';
    // Outline
    ctx.strokeStyle = '#000';
    ctx.lineWidth = 4;
    ctx.strokeText(p.text, screenX, screenY);
    // Fill
    ctx.fillStyle = p.color;
    ctx.fillText(p.text, screenX, screenY);
  }
  ctx.globalAlpha = 1;
}

// Procedural snow dots (fixed seed for stability)
const snowDots: { x: number; y: number; size: number }[] = [];
for (let i = 0; i < 200; i++) {
  snowDots.push({
    x: ((i * 7919 + 42) % CANVAS_WIDTH),
    y: ((i * 6271 + 13) % 2000),
    size: (i % 3) + 1,
  });
}

// Debug mode: toggle with ?debug in URL hash (e.g. /#/host?debug&mode=test)
const _hashQuery = window.location.hash.includes('?') ? window.location.hash.split('?')[1] : '';
let debugHitboxes = new URLSearchParams(_hashQuery).has('debug') || new URLSearchParams(window.location.search).has('debug');
export function setDebugHitboxes(v: boolean) { debugHitboxes = v; }

// Must match server constants
const SKI_PLAYER_HB_W = 80;
const SKI_PLAYER_HB_H = 100;
const SKI_SNOWBALL_RADIUS = 15;
const SKI_PLAYER_BOUNCE_DIST = SKI_PLAYER_HB_W + 10;

export function renderSkiFrame(
  ctx: CanvasRenderingContext2D,
  state: SkiState | null,
  myPlayerId: string | null,
) {
  const w = CANVAS_WIDTH;
  const h = CANVAS_HEIGHT;
  ctx.clearRect(0, 0, w, h);

  if (!state) {
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, '#87CEEB');
    grad.addColorStop(1, '#E8F4FD');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#333';
    ctx.font = `bold 48px ${RETRO_FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText('Ski Mode', w / 2, h / 2);
    return;
  }

  const { players, obstacles, snowballs, yeti, cameraY, timeRemaining } = state;

  // ── Snow background ──
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, '#87CEEB');
  grad.addColorStop(0.15, '#B0D4E8');
  grad.addColorStop(0.2, '#E8F4FD');
  grad.addColorStop(1, '#F0F8FF');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Snow texture dots
  ctx.fillStyle = 'rgba(200, 210, 220, 0.4)';
  for (const dot of snowDots) {
    const screenY = ((dot.y - cameraY * 0.3) % 2000 + 2000) % 2000;
    if (screenY >= 0 && screenY < h) {
      ctx.fillRect(dot.x, screenY, dot.size, dot.size);
    }
  }

  ctx.strokeStyle = 'rgba(180, 200, 220, 0.3)';
  ctx.lineWidth = 2;

  // ── Obstacles ──
  for (const obs of obstacles) {
    const screenX = obs.x;
    const screenY = obs.y - cameraY;
    if (screenY < -100 || screenY > h + 100) continue;

    if (obs.type === 'tree') {
      drawObstacleSprite(ctx, screenX, screenY, '/generated/tree-sprite.png', 90) || drawTree(ctx, screenX, screenY);
    } else if (obs.type === 'rock') {
      drawObstacleSprite(ctx, screenX, screenY, '/generated/rock-sprite.png', 90) || drawRock(ctx, screenX, screenY);
    } else if (obs.type === 'jump') {
      drawObstacleSprite(ctx, screenX, screenY, '/generated/jump-sprite.png', 240) || drawJump(ctx, screenX, screenY);
    } else if (obs.type === 'food') {
      const foodUrl = `/generated/${obs.subtype || 'sushi'}-sprite.png`;
      drawObstacleSprite(ctx, screenX, screenY, foodUrl, 110) || drawFood(ctx, screenX, screenY, obs.subtype || 'sushi');
    }
  }

  // ── Snowballs ──
  const currentSnowballCount = snowballs ? snowballs.length : 0;
  if (snowballs) {
    for (const sb of snowballs) {
      const sbScreenX = sb.x;
      const sbScreenY = sb.y - cameraY;
      if (sbScreenY < -30 || sbScreenY > h + 30) continue;

      // Drop shadow on ground
      ctx.fillStyle = 'rgba(0, 0, 0, 0.25)';
      ctx.beginPath();
      ctx.ellipse(sbScreenX + 3, sbScreenY + 10, 9, 4, 0, 0, Math.PI * 2);
      ctx.fill();

      // Black outline
      ctx.fillStyle = '#000000';
      ctx.beginPath();
      ctx.arc(sbScreenX, sbScreenY, 9, 0, Math.PI * 2);
      ctx.fill();

      // White snowball
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(sbScreenX, sbScreenY, 7, 0, Math.PI * 2);
      ctx.fill();

      // Highlight
      ctx.fillStyle = 'rgba(200, 230, 255, 0.8)';
      ctx.beginPath();
      ctx.arc(sbScreenX - 2, sbScreenY - 2, 3, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  // Detect snowball impacts: if count dropped AND a player just got wiped out, spawn snow particles
  if (currentSnowballCount < prevSnowballCount) {
    for (const player of Object.values(players)) {
      const pw = prevWipeout[player.id] ?? 0;
      if (player.wipeoutTimer > 0 && pw === 0) {
        const screenX = player.x;
        const screenY = player.y - cameraY;
        spawnParticles(screenX, screenY, ['#FFFFFF', '#D0E8F0', '#B0D0E8', '#87CEEB'], 15);
      }
    }
  }
  prevSnowballCount = currentSnowballCount;

  // ── Players ──
  const playerList = Object.values(players);
  for (const player of playerList) {
    const screenX = player.x;
    const screenY = player.y - cameraY;
    if (screenY < -100 || screenY > h + 100) continue;

    // Detect state transitions for particles
    const pt = prevTrick[player.id] ?? 0;
    const pw = prevWipeout[player.id] ?? 0;
    if (player.trickTimer > 0 && pt === 0) {
      // Jump! — sparkle burst
      spawnParticles(screenX, screenY, ['#FFD700', '#4ECDC4', '#FF6B6B', '#FFFFFF', '#A8E6CF'], 18);
    }
    if (player.wipeoutTimer > 0 && pw === 0) {
      // Crash! — snow/debris burst
      spawnParticles(screenX, screenY, ['#FFFFFF', '#D0D8E0', '#B0B8C0', '#FF6B6B'], 12);
    }
    prevTrick[player.id] = player.trickTimer;
    prevWipeout[player.id] = player.wipeoutTimer;

    // Detect score changes for floating popups
    const ps = prevScore[player.id] ?? player.score;
    if (player.score !== ps) {
      spawnScorePopup(player.x, player.y - 30, player.score - ps);
    }
    prevScore[player.id] = player.score;

    // Wipeout — shake side-to-side, drift up to show slowing
    if (player.wipeoutTimer > 0) {
      const shake = Math.sin(player.wipeoutTimer * 1.5) * 8;
      const driftUp = (45 - player.wipeoutTimer) * 0.6;
      drawSkier(ctx, screenX + shake, screenY - driftUp, player);
    } else if (player.trickTimer > 0) {
      // Trick animation: scale up to show "air"
      const trickScale = 1.0 + 0.4 * Math.sin((player.trickTimer / 30) * Math.PI);
      ctx.save();
      ctx.translate(screenX, screenY);
      ctx.scale(trickScale, trickScale);
      drawSkierTrick(ctx, 0, 0, player);
      ctx.restore();
    } else {
      drawSkier(ctx, screenX, screenY, player);
    }

    // ── Aim arrow ──
    if ((player.aimDx !== 0 || player.aimDy !== 0) && player.alive && player.wipeoutTimer === 0) {
      drawAimArrow(ctx, screenX, screenY, player.aimDx, player.aimDy, player.color);
    }

  }

  // ── Particles (drawn on top of players) ──
  updateAndDrawParticles(ctx);

  // ── Floating score popups ──
  updateAndDrawScorePopups(ctx, cameraY);

  // ── Yeti ──
  if (yeti) {
    const yetiScreenX = yeti.x;
    const yetiScreenY = yeti.y - cameraY;
    if (yetiScreenY > -100 && yetiScreenY < h + 100) {
      drawYeti(ctx, yetiScreenX, yetiScreenY);
    }
  }

  // ── Debug hitboxes ──
  if (debugHitboxes) {
    ctx.lineWidth = 2;

    // Obstacle hitboxes
    for (const obs of obstacles) {
      const sx = obs.x;
      const sy = obs.y - cameraY;
      if (sy < -200 || sy > h + 200) continue;
      const ox = sx - obs.w / 2, oy = sy - obs.h / 2;
      ctx.strokeStyle = obs.type === 'food' ? 'rgba(0,255,0,0.8)' :
                        obs.type === 'jump' ? 'rgba(0,150,255,0.8)' :
                        'rgba(255,0,0,0.8)';
      ctx.strokeRect(ox, oy, obs.w, obs.h);
      ctx.fillStyle = ctx.strokeStyle.replace('0.8', '0.15');
      ctx.fillRect(ox, oy, obs.w, obs.h);
    }

    // Player hitboxes
    for (const player of playerList) {
      const sx = player.x;
      const sy = player.y - cameraY;
      if (sy < -100 || sy > h + 100) continue;
      // Obstacle collision box (cyan)
      const px = sx - SKI_PLAYER_HB_W / 2, py = sy - SKI_PLAYER_HB_H;
      ctx.strokeStyle = 'rgba(0,255,255,0.9)';
      ctx.strokeRect(px, py, SKI_PLAYER_HB_W, SKI_PLAYER_HB_H);
      // Snowball hit box (yellow, expanded by snowball radius)
      const sbw = SKI_PLAYER_HB_W + SKI_SNOWBALL_RADIUS * 2;
      const sbh = SKI_PLAYER_HB_H + SKI_SNOWBALL_RADIUS * 2;
      ctx.strokeStyle = 'rgba(255,255,0,0.5)';
      ctx.setLineDash([4, 4]);
      ctx.strokeRect(sx - sbw / 2, sy - sbh + SKI_SNOWBALL_RADIUS, sbw, sbh);
      ctx.setLineDash([]);
      // Player-player bounce radius (magenta circle)
      ctx.strokeStyle = 'rgba(255,0,255,0.4)';
      ctx.beginPath();
      ctx.arc(sx, sy, SKI_PLAYER_BOUNCE_DIST / 2, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Snowball positions
    if (snowballs) {
      for (const sb of snowballs) {
        const sx = sb.x;
        const sy = sb.y - cameraY;
        ctx.strokeStyle = 'rgba(255,165,0,0.8)';
        ctx.beginPath();
        ctx.arc(sx, sy, SKI_SNOWBALL_RADIUS, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    // Legend
    ctx.fillStyle = 'rgba(0,0,0,0.7)';
    ctx.fillRect(8, h - 120, 260, 112);
    ctx.font = '12px monospace';
    ctx.textAlign = 'left';
    ctx.fillStyle = 'cyan'; ctx.fillText('--- Player hitbox (obstacle)', 16, h - 100);
    ctx.fillStyle = 'yellow'; ctx.fillText('- - Snowball hit zone', 16, h - 82);
    ctx.fillStyle = 'magenta'; ctx.fillText('( ) Bounce radius', 16, h - 64);
    ctx.fillStyle = 'red'; ctx.fillText('--- Obstacle (tree/rock)', 16, h - 46);
    ctx.fillStyle = 'lime'; ctx.fillText('--- Food pickup', 16, h - 28);
    ctx.fillStyle = '#4af'; ctx.fillText('--- Jump', 16, h - 10);
  }

  // ── HUD ──
  // Timer (top center)
  const mins = Math.floor(timeRemaining / 60);
  const secs = timeRemaining % 60;
  const timeStr = `${mins}:${secs.toString().padStart(2, '0')}`;
  ctx.fillStyle = 'rgba(0, 0, 0, 0.6)';
  ctx.fillRect(w / 2 - 60, 12, 120, 50);
  ctx.fillStyle = timeRemaining <= 15 ? '#FF6B6B' : '#fff';
  ctx.font = `bold 32px ${RETRO_FONT}`;
  ctx.textAlign = 'center';
  ctx.fillText(timeStr, w / 2, 48);

  // Scoreboard (top right)
  const sorted = [...playerList].sort((a, b) => b.score - a.score);
  ctx.textAlign = 'right';
  for (let i = 0; i < Math.min(sorted.length, 6); i++) {
    const p = sorted[i];
    const yPos = 30 + i * 28;
    ctx.fillStyle = 'rgba(0, 0, 0, 0.5)';
    ctx.fillRect(w - 280, yPos - 18, 268, 26);
    ctx.fillStyle = p.color;
    ctx.font = `bold 18px ${RETRO_FONT}`;
    ctx.fillText(`${p.name}: ${p.score} pts`, w - 24, yPos);
  }
}

const SKIER_SCALE = 0.26; // 50% bigger than 0.175

function drawSkier(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  player: SkiPlayer,
) {
  if (player.spriteUrl) {
    const img = loadSprite(player.spriteUrl);
    if (img) {
      // Determine frame: 0=straight, 1=left, 2=right
      // SWAPPED: sprite frame 1 is right in the image, frame 2 is left (directions were flipped)
      let frame = 0;
      if (player.vx < -3) frame = 2;
      else if (player.vx > 3) frame = 1;
      drawSprite(ctx, player.spriteUrl, x, y, frame, SKIER_SCALE, false);
      return;
    }
  }

  // Fallback: simple skier shape
  const color = player.color;
  const s = 0.75;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);

  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(0, -12, 6, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillRect(-3, -6, 6, 10);

  ctx.fillStyle = '#444';
  const skew = player.vx * 0.5;
  ctx.fillRect(-8 + skew, 4, 16, 3);

  ctx.strokeStyle = '#666';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(-3, -2);
  ctx.lineTo(-12, 6);
  ctx.moveTo(3, -2);
  ctx.lineTo(12, 6);
  ctx.stroke();

  ctx.fillStyle = '#000';
  ctx.fillRect(-3, -14, 2, 2);
  ctx.fillRect(1, -14, 2, 2);

  ctx.restore();
}

function drawSkierTrick(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  player: SkiPlayer,
) {
  if (player.spriteUrl) {
    const img = loadSprite(player.spriteUrl);
    if (img) {
      // Use frame 3 (trick pose) during trick animation
      drawSprite(ctx, player.spriteUrl, x, y, 3, SKIER_SCALE, false);
      return;
    }
  }
  // Fallback to normal skier
  drawSkier(ctx, x, y, player);
}

// Draw a generated sprite for obstacles/food — returns true if sprite loaded
function drawObstacleSprite(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  url: string,
  size: number,
): boolean {
  const img = loadSprite(url);
  if (!img) return false;
  const scale = size / Math.max(img.width, img.height);
  const w = img.width * scale;
  const h = img.height * scale;
  ctx.drawImage(img, x - w / 2, y - h / 2, w, h);
  return true;
}

function drawFood(ctx: CanvasRenderingContext2D, x: number, y: number, subtype: string) {
  // Fallback food rendering — glowing pickup
  const s = 2;

  // Glow
  ctx.fillStyle = 'rgba(255, 215, 0, 0.15)';
  ctx.beginPath();
  ctx.arc(x, y, 24 * s, 0, Math.PI * 2);
  ctx.fill();

  // Shadow
  ctx.fillStyle = 'rgba(0, 0, 0, 0.15)';
  ctx.beginPath();
  ctx.ellipse(x + 2, y + 8 * s, 12 * s, 5 * s, 0, 0, Math.PI * 2);
  ctx.fill();

  // Plate
  ctx.fillStyle = '#F5F5DC';
  ctx.beginPath();
  ctx.ellipse(x, y, 14 * s, 8 * s, 0, 0, Math.PI * 2);
  ctx.fill();

  // Food on plate
  if (subtype === 'lasagna') {
    ctx.fillStyle = '#D2691E';
    ctx.fillRect(x - 8 * s, y - 6 * s, 16 * s, 10 * s);
    ctx.fillStyle = '#FF6347';
    ctx.fillRect(x - 7 * s, y - 5 * s, 14 * s, 3 * s);
    ctx.fillStyle = '#FFD700';
    ctx.fillRect(x - 7 * s, y - 2 * s, 14 * s, 2 * s);
  } else if (subtype === 'enchilada') {
    ctx.fillStyle = '#8B4513';
    ctx.beginPath();
    ctx.ellipse(x, y - 2 * s, 10 * s, 5 * s, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#FF4500';
    ctx.beginPath();
    ctx.ellipse(x, y - 3 * s, 8 * s, 3 * s, 0, 0, Math.PI * 2);
    ctx.fill();
  } else {
    // Sushi
    ctx.fillStyle = '#2F4F4F';
    ctx.fillRect(x - 6 * s, y - 4 * s, 12 * s, 8 * s);
    ctx.fillStyle = '#FFF';
    ctx.fillRect(x - 5 * s, y - 3 * s, 10 * s, 4 * s);
    ctx.fillStyle = '#FF6347';
    ctx.fillRect(x - 4 * s, y - 2 * s, 8 * s, 2 * s);
  }

  // Label
  ctx.fillStyle = '#FFD700';
  ctx.font = `bold 16px ${RETRO_FONT}`;
  ctx.textAlign = 'center';
  ctx.fillText('+' + 150, x, y - 18 * s);
}

function drawAimArrow(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  aimDx: number,
  aimDy: number,
  color: string,
) {
  const arrowLen = 80;
  const headLen = 18;
  const endX = x + aimDx * arrowLen;
  const endY = y + aimDy * arrowLen;
  const angle = Math.atan2(aimDy, aimDx);

  ctx.save();

  // Arrow shaft — black outline then colored fill
  ctx.strokeStyle = '#000';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(endX, endY);
  ctx.stroke();

  ctx.strokeStyle = color;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(endX, endY);
  ctx.stroke();

  // Arrowhead
  const a1x = endX - headLen * Math.cos(angle - 0.45);
  const a1y = endY - headLen * Math.sin(angle - 0.45);
  const a2x = endX - headLen * Math.cos(angle + 0.45);
  const a2y = endY - headLen * Math.sin(angle + 0.45);

  ctx.fillStyle = '#000';
  ctx.beginPath();
  ctx.moveTo(endX + Math.cos(angle) * 3, endY + Math.sin(angle) * 3);
  ctx.lineTo(a1x - Math.cos(angle + Math.PI / 2) * 2, a1y - Math.sin(angle + Math.PI / 2) * 2);
  ctx.lineTo(a2x + Math.cos(angle + Math.PI / 2) * 2, a2y + Math.sin(angle + Math.PI / 2) * 2);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(endX, endY);
  ctx.lineTo(a1x, a1y);
  ctx.lineTo(a2x, a2y);
  ctx.closePath();
  ctx.fill();

  ctx.restore();
}

function drawTree(ctx: CanvasRenderingContext2D, x: number, y: number) {
  const s = 3;
  ctx.fillStyle = 'rgba(0, 0, 0, 0.15)';
  ctx.beginPath();
  ctx.ellipse(x + 3 * s, y + 2 * s, 14 * s, 6 * s, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#8B4513';
  ctx.fillRect(x - 3 * s, y - 5 * s, 6 * s, 12 * s);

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

  ctx.fillStyle = 'rgba(255, 255, 255, 0.7)';
  ctx.beginPath();
  ctx.moveTo(x, y - 30 * s);
  ctx.lineTo(x - 5 * s, y - 24 * s);
  ctx.lineTo(x + 5 * s, y - 24 * s);
  ctx.closePath();
  ctx.fill();
}

function drawRock(ctx: CanvasRenderingContext2D, x: number, y: number) {
  ctx.fillStyle = 'rgba(0, 0, 0, 0.15)';
  ctx.beginPath();
  ctx.ellipse(x + 2, y + 2, 14, 7, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#808080';
  ctx.beginPath();
  ctx.moveTo(x - 12, y + 3);
  ctx.lineTo(x - 8, y - 8);
  ctx.lineTo(x + 2, y - 11);
  ctx.lineTo(x + 11, y - 5);
  ctx.lineTo(x + 12, y + 4);
  ctx.closePath();
  ctx.fill();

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
  const s = 2.5; // bigger jumps to match tree scale

  // Shadow
  ctx.fillStyle = 'rgba(0, 0, 0, 0.1)';
  ctx.beginPath();
  ctx.ellipse(x, y + 5 * s, 22 * s, 8 * s, 0, 0, Math.PI * 2);
  ctx.fill();

  // Snow mound base
  ctx.fillStyle = '#E0EAF0';
  ctx.beginPath();
  ctx.ellipse(x, y, 20 * s, 10 * s, 0, 0, Math.PI * 2);
  ctx.fill();

  // Ramp top (lighter)
  ctx.fillStyle = '#F0F8FF';
  ctx.beginPath();
  ctx.ellipse(x, y - 2 * s, 16 * s, 7 * s, 0, 0, Math.PI * 2);
  ctx.fill();

  // Arrow indicator
  ctx.fillStyle = '#4ECDC4';
  ctx.font = `bold ${Math.round(20 * s)}px ${RETRO_FONT}`;
  ctx.textAlign = 'center';
  ctx.fillText('⬆', x, y - 4 * s);

  // Label
  ctx.fillStyle = 'rgba(78, 205, 196, 0.8)';
  ctx.font = `bold ${Math.round(10 * s)}px ${RETRO_FONT}`;
  ctx.fillText('JUMP', x, y + 6 * s);
}

function drawYeti(ctx: CanvasRenderingContext2D, x: number, y: number) {
  ctx.fillStyle = 'rgba(0, 0, 0, 0.2)';
  ctx.beginPath();
  ctx.ellipse(x, y + 35, 25, 10, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#D0D0D0';
  ctx.beginPath();
  ctx.ellipse(x, y, 25, 35, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#E8E8E8';
  ctx.beginPath();
  ctx.ellipse(x, y - 5, 20, 28, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#C8C8C8';
  ctx.beginPath();
  ctx.arc(x, y - 35, 18, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#E0E0E0';
  ctx.beginPath();
  ctx.arc(x, y - 32, 12, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#FF0000';
  ctx.beginPath();
  ctx.arc(x - 6, y - 38, 3, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(x + 6, y - 38, 3, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#FF4444';
  ctx.beginPath();
  ctx.arc(x - 6, y - 38, 1.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(x + 6, y - 38, 1.5, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = '#666';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(x, y - 28, 6, 0.2, Math.PI - 0.2);
  ctx.stroke();

  ctx.fillStyle = '#C8C8C8';
  ctx.beginPath();
  ctx.ellipse(x - 28, y - 5, 8, 18, -0.3, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(x + 28, y - 5, 8, 18, 0.3, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#444';
  for (let i = -1; i <= 1; i++) {
    ctx.beginPath();
    ctx.arc(x - 32 + i * 4, y + 10, 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(x + 32 + i * 4, y + 10, 2, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.fillStyle = '#FF0000';
  ctx.font = `bold 16px ${RETRO_FONT}`;
  ctx.textAlign = 'center';
  ctx.fillText('YETI', x, y - 58);
}
