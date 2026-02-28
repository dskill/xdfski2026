import { createServer as createHttpServer } from 'http';
import { readFile, writeFile, mkdir } from 'fs/promises';
import { readFileSync, existsSync, readdirSync, statSync } from 'fs';
import { randomUUID } from 'crypto';
import { WebSocketServer } from 'ws';
import jwt from 'jsonwebtoken';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { networkInterfaces } from 'os';

const __dirname = dirname(fileURLToPath(import.meta.url));

// Load .env
try {
  const envFile = readFileSync(join(__dirname, '.env'), 'utf8');
  for (const line of envFile.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    const value = trimmed.slice(eq + 1).trim();
    if (!process.env[key]) process.env[key] = value;
  }
} catch {}

const PORT = 8000;
const JWT_SECRET = 'desert-golf-jam-2026';
const TICK_RATE = 30;
const TICK_INTERVAL = 1000 / TICK_RATE;
const MAX_PLAYERS = 10;
const TOTAL_HOLES = 9;
const COUNTDOWN_SECONDS = 10;
const RESULTS_SECONDS = 3;
const MAX_HOLE_SECONDS = 60;
const MAX_POWER = 180;
const GRAVITY = 0.6;
const BOUNCE_DAMPING = 0.45;
const FRICTION = 0.98;
const REST_THRESHOLD = 0.5;
const BALL_RADIUS = 8;
const HOLE_RADIUS = 16;

// ─── Ski Mode Constants ───
const SKI_CAMERA_SPEED = 6;          // constant downhill camera scroll per tick
const SKI_LATERAL_DRAG = 0.92;
const SKI_MAX_LATERAL_SPEED = 8;     // cap on left/right speed
const SKI_IMPULSE_SCALE = 1.0;       // reduced from 3.0 — less sensitive input
const SKI_VERTICAL_IMPULSE_SCALE = 0.5; // gentle speed tweak from analog up/down
const SKI_SPEED_VARIANCE = 2;        // how much faster/slower than camera player can go
const SKI_WIPEOUT_TICKS = 45;
const SKI_COURSE_WIDTH = 1920;
const SKI_OBSTACLE_BAND = 400;
const SKI_DISTANCE_LIMIT = 50000;
const SKI_YETI_SPAWN = 12000;
const SKI_YETI_SPEED = 16;
const SKI_YETI_SPAWN_OFFSET = 120;
const CANVAS_HEIGHT = 1080;
const DEFAULT_SPRITE_URL = '/generated/default-sprite.png';

function getLatestGeneratedSpriteUrl() {
  const dir = join(__dirname, 'public', 'generated');
  if (!existsSync(dir)) return null;

  try {
    const files = readdirSync(dir);
    let latestFile = null;
    let latestMtime = 0;

    for (const file of files) {
      if (!file.endsWith('-sprite.png')) continue;
      const full = join(dir, file);
      const mtime = statSync(full).mtimeMs;
      if (mtime > latestMtime) {
        latestMtime = mtime;
        latestFile = file;
      }
    }

    return latestFile ? `/generated/${latestFile}` : null;
  } catch (error) {
    console.error('[SPRITE] Failed to resolve latest generated sprite:', error);
    return null;
  }
}

// ─── Generate Default Sprite on Startup ───
async function generateDefaultSprite() {
  const dir = join(__dirname, 'public', 'generated');
  await mkdir(dir, { recursive: true });
  const defaultPath = join(dir, 'default-sprite.png');
  if (existsSync(defaultPath)) {
    console.log('[SPRITE] Default sprite already exists');
    return;
  }

  const GEMINI_KEY = process.env.GEMINI_API_KEY;
  if (!GEMINI_KEY) {
    console.log('[SPRITE] No GEMINI_API_KEY — skipping default sprite generation');
    return;
  }

  console.log('[SPRITE] Generating default sprite...');
  try {
    const prompt = `Create a pixel art character sprite sheet for a top-down 2D skiing game.
Create a horizontal sprite sheet with exactly 3 frames, each 64x64 pixels (total image: 192x64).
The character is viewed from above/behind as they ski DOWNHILL (toward the bottom of the screen).

Frame 1 (leftmost): Skiing straight down — skis parallel, pointing down, body centered
Frame 2 (middle): Turning LEFT — skis angled to the LEFT side of the frame, body leaning left
Frame 3 (rightmost): Turning RIGHT — skis angled to the RIGHT side of the frame, body leaning right

IMPORTANT: The skis must always point in the direction of travel. When turning left, both skis angle left. When turning right, both skis angle right. When going straight, skis point straight down.

The character is a generic skier wearing a blue ski jacket, red ski pants, goggles, and holding ski poles. They should be on skis.
Style: 16-bit retro pixel art, bright colors, clean outlines, solid pure white (#FFFFFF) background.
Output ONLY the sprite sheet image, no text.`;

    const geminiRes = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-image-preview:generateContent?key=${GEMINI_KEY}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { responseModalities: ['IMAGE'] },
        }),
      }
    );

    if (!geminiRes.ok) {
      console.error('[SPRITE] Gemini error generating default sprite:', await geminiRes.text());
      return;
    }

    const json = await geminiRes.json();
    const parts = json.candidates?.[0]?.content?.parts || [];
    const imagePart = parts.find(p => p.inlineData?.mimeType?.startsWith('image/'));

    if (!imagePart?.inlineData?.data) {
      console.error('[SPRITE] No image in Gemini response for default sprite');
      return;
    }

    await writeFile(defaultPath, Buffer.from(imagePart.inlineData.data, 'base64'));
    console.log('[SPRITE] Default sprite generated successfully');
  } catch (e) {
    console.error('[SPRITE] Error generating default sprite:', e.message);
  }
}

// Fire and forget — don't block startup
generateDefaultSprite();

// ─── Terrain Generation (same as client) ───

function mulberry32(seed) {
  return function () {
    let t = (seed += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function generateTerrain(seed) {
  const rng = mulberry32(seed);
  const width = 1920;
  const heights = new Float64Array(width);
  const canvasH = 1080;
  const padding = 120;

  const midY = canvasH * 0.65;
  const spread = canvasH * 0.1; // much flatter — only ±10% of canvas height
  const minY = midY - spread;
  const maxY = midY + spread;

  // Polygon vertices — fewer for gentler terrain
  const numVerts = 4 + Math.floor(rng() * 4);
  const verts = [];

  const teeEndY = midY + (rng() - 0.5) * spread;
  verts.push({ x: 0, y: teeEndY });

  for (let i = 1; i < numVerts - 1; i++) {
    const t = i / (numVerts - 1);
    verts.push({ x: t * width, y: minY + rng() * (maxY - minY) });
  }

  const holeEndY = midY + (rng() - 0.5) * spread;
  verts.push({ x: width - 1, y: holeEndY });

  verts.sort((a, b) => a.x - b.x);

  // Linear interpolation between vertices
  let vi = 0;
  for (let x = 0; x < width; x++) {
    while (vi < verts.length - 2 && x >= verts[vi + 1].x) vi++;
    const v0 = verts[vi];
    const v1 = verts[vi + 1];
    const t = v1.x === v0.x ? 0 : (x - v0.x) / (v1.x - v0.x);
    heights[x] = v0.y + (v1.y - v0.y) * t;
  }

  const teeX = padding;
  const flatTeeY = heights[teeX];
  for (let x = Math.max(0, teeX - 30); x <= Math.min(width - 1, teeX + 30); x++) {
    heights[x] = flatTeeY;
  }

  const holeX = width - padding;
  const flatHoleY = heights[holeX];
  for (let x = Math.max(0, holeX - 30); x <= Math.min(width - 1, holeX + 30); x++) {
    heights[x] = flatHoleY;
  }

  for (let x = holeX - HOLE_RADIUS; x <= holeX + HOLE_RADIUS; x++) {
    if (x >= 0 && x < width) {
      const dist = Math.abs(x - holeX) / HOLE_RADIUS;
      heights[x] = flatHoleY + (1 - dist * dist) * 5;
    }
  }
  const holeY = heights[holeX];

  return { heights: Array.from(heights), teeX, teeY: heights[teeX] - 1, holeX, holeY, width };
}

function getTerrainHeight(heights, x) {
  if (x <= 0) return heights[0];
  if (x >= heights.length - 1) return heights[heights.length - 1];
  const ix = Math.floor(x);
  const frac = x - ix;
  return heights[ix] * (1 - frac) + heights[ix + 1] * frac;
}

function getTerrainNormal(heights, x) {
  const x0 = Math.max(0, Math.floor(x) - 1);
  const x1 = Math.min(heights.length - 1, Math.floor(x) + 1);
  const dy = heights[x1] - heights[x0];
  const dx = x1 - x0;
  const len = Math.sqrt(dx * dx + dy * dy);
  // Outward normal (pointing away from ground toward ball/air)
  return { nx: dy / len, ny: -dx / len };
}

// ─── Physics ───

function stepBall(ball, heights, holeX, holeY, levelWidth) {
  let { x, y, vx, vy } = ball;
  vy += GRAVITY;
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
    y = terrainY - BALL_RADIUS;
    const dot = vx * nx + vy * ny;
    if (dot < 0) {
      // Ball is moving into the surface
      const impactSpeed = -dot;
      if (impactSpeed > 2) {
        // Significant impact: bounce with damping
        vx -= 2 * dot * nx;
        vy -= 2 * dot * ny;
        vx *= BOUNCE_DAMPING;
        vy *= BOUNCE_DAMPING;
      } else {
        // Rolling contact: remove normal component, keep tangential
        vx -= dot * nx;
        vy -= dot * ny;
      }
    }
    vx *= FRICTION;

    // Rest detection: on the ground with low speed
    if (Math.abs(vx) < REST_THRESHOLD && Math.abs(vy) < REST_THRESHOLD * 3) {
      vx = 0;
      vy = 0;
      atRest = true;
    }
  }

  // Kill tiny horizontal drift
  if (Math.abs(vx) < 0.05) vx = 0;
  // Snap to ground if very close, barely moving, and terrain is flat
  if (Math.abs(vx) < 0.1 && y >= terrainY - BALL_RADIUS - 2) {
    const slope = Math.abs(getTerrainHeight(heights, x + 1) - getTerrainHeight(heights, x - 1)) / 2;
    if (slope < 0.5) {
      vx = 0;
      vy = 0;
      y = terrainY - BALL_RADIUS;
      atRest = true;
    }
  }

  // Hole gravity well: pull ball toward hole when nearby
  const hDistToHole = Math.abs(x - holeX);
  if (hDistToHole < HOLE_RADIUS * 2) {
    const pullStrength = 0.3 * (1 - hDistToHole / (HOLE_RADIUS * 2));
    vx += (holeX - x) > 0 ? pullStrength : -pullStrength;
  }

  // Hole detection
  const distToHole = Math.sqrt((x - holeX) ** 2 + (y - (holeY - BALL_RADIUS)) ** 2);
  if (distToHole < HOLE_RADIUS) {
    const speed = Math.sqrt(vx * vx + vy * vy);
    if (speed < 20) {
      sunk = true;
      x = holeX;
      y = holeY - BALL_RADIUS;
      vx = 0;
      vy = 0;
    }
  }

  return { ball: { x, y, vx, vy }, sunk, atRest, outOfBounds: false };
}

// ─── Room & Game State ───

const rooms = new Map();

const PLAYER_COLORS = [
  '#FF6B6B', '#4ECDC4', '#45B7D1', '#96CEB4',
  '#FFEAA7', '#DDA0DD', '#98D8C8', '#F7DC6F',
  '#BB8FCE', '#85C1E9',
];

const connectionAttempts = new Map();
const RATE_LIMIT_WINDOW = 60000;
const MAX_CONNECTIONS_PER_WINDOW = 30;

const MIME_TYPES = {
  '.html': 'text/html', '.js': 'application/javascript', '.mjs': 'application/javascript',
  '.css': 'text/css', '.json': 'application/json', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon', '.woff': 'font/woff', '.woff2': 'font/woff2',
  '.map': 'application/json', '.webp': 'image/webp',
};

// ─── HTTP Handler ───

const requestHandler = async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);

  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  // Auth endpoint — simplified (no Supabase, just JWT for room/player)
  if (url.pathname === '/api/auth' && req.method === 'POST') {
    let body = '';
    req.on('data', chunk => body += chunk);
    req.on('end', () => {
      try {
        const { username, roomId, role } = JSON.parse(body);
        if (!roomId) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Missing roomId' }));
          return;
        }
        const id = randomUUID();
        const token = jwt.sign(
          { username: username || 'Player', roomId, id, role: role || 'player' },
          JWT_SECRET,
          { expiresIn: '24h' }
        );
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ token, id, username: username || 'Player' }));
      } catch (e) {
        console.error('[AUTH] Error:', e);
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Invalid JSON: ' + e.message }));
      }
    });
    return;
  }

  // Create room
  if (url.pathname === '/api/create-room' && req.method === 'POST') {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
    let code;
    let attempts = 0;
    do {
      code = '';
      for (let i = 0; i < 4; i++) code += chars[Math.floor(Math.random() * chars.length)];
      attempts++;
    } while (rooms.has(code) && attempts < 100);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ roomId: code }));
    return;
  }

  // Local IP
  if (url.pathname === '/api/local-ip' && req.method === 'GET') {
    const nets = networkInterfaces();
    let localIp = 'localhost';
    for (const name of Object.keys(nets)) {
      for (const net of nets[name]) {
        if (net.family === 'IPv4' && !net.internal) {
          localIp = net.address;
          break;
        }
      }
      if (localIp !== 'localhost') break;
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ip: localIp, port: PORT }));
    return;
  }

  // Generate sprite via Gemini
  if (url.pathname === '/api/generate-sprite' && req.method === 'POST') {
    const GEMINI_KEY = process.env.GEMINI_API_KEY;
    if (!GEMINI_KEY) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'GEMINI_API_KEY not configured' }));
      return;
    }
    let body = '';
    req.on('data', chunk => body += chunk);
    req.on('end', async () => {
      try {
        const { selfieDataUrl, playerId, clothingDescription } = JSON.parse(body);
        if (!selfieDataUrl || !playerId) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Missing selfieDataUrl or playerId' }));
          return;
        }

        const base64Match = selfieDataUrl.match(/^data:image\/(\w+);base64,(.+)$/);
        if (!base64Match) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Invalid image data URL' }));
          return;
        }
        const mimeType = `image/${base64Match[1]}`;
        const base64Data = base64Match[2];

        let prompt = `Convert this selfie photo into a pixel art character sprite sheet for a top-down 2D skiing game.
Create a horizontal sprite sheet with exactly 3 frames, each 64x64 pixels (total image: 192x64).
The character is viewed from above/behind as they ski DOWNHILL (toward the bottom of the screen).

Frame 1 (leftmost): Skiing straight down — skis parallel, pointing down, body centered
Frame 2 (middle): Turning LEFT — skis angled to the LEFT side of the frame, body leaning left
Frame 3 (rightmost): Turning RIGHT — skis angled to the RIGHT side of the frame, body leaning right

IMPORTANT: The skis must always point in the direction of travel. When turning left, both skis angle left. When turning right, both skis angle right. When going straight, skis point straight down.

The character should be wearing ski gear: goggles, ski jacket, ski pants, and holding ski poles. They should be on skis.
Style: 16-bit retro pixel art, bright colors, clean outlines, solid pure white (#FFFFFF) background.
The character should be recognizable as the person in the photo but stylized as pixel art.
Output ONLY the sprite sheet image, no text.`;
        if (clothingDescription && clothingDescription.trim()) {
          prompt += `\nAdditional clothing details: ${clothingDescription.trim()}`;
        }

        const geminiRes = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-image-preview:generateContent?key=${GEMINI_KEY}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              contents: [{
                parts: [
                  { text: prompt },
                  { inlineData: { mimeType, data: base64Data } },
                ],
              }],
              generationConfig: {
                responseModalities: ['IMAGE'],
              },
            }),
          }
        );

        if (!geminiRes.ok) {
          const text = await geminiRes.text();
          console.error('[SPRITE] Gemini error:', text);
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Sprite generation failed' }));
          return;
        }

        const json = await geminiRes.json();
        const parts = json.candidates?.[0]?.content?.parts || [];
        const imagePart = parts.find(p => p.inlineData?.mimeType?.startsWith('image/'));

        if (!imagePart?.inlineData?.data) {
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'No image in Gemini response' }));
          return;
        }

        // Save sprite to public/generated/
        const dir = join(__dirname, 'public', 'generated');
        await mkdir(dir, { recursive: true });
        const filename = `${playerId}-sprite.png`;
        await writeFile(join(dir, filename), Buffer.from(imagePart.inlineData.data, 'base64'));

        const spriteUrl = `/generated/${filename}`;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ spriteUrl }));
      } catch (e) {
        console.error('[SPRITE] Error:', e.message);
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Failed to generate sprite' }));
      }
    });
    return;
  }

  // Serve static files — dist/ first, then public/
  let filePath = url.pathname === '/' ? '/index.html' : url.pathname;
  const ext = filePath.substring(filePath.lastIndexOf('.')) || '.html';

  try {
    const content = await readFile(join(__dirname, 'dist', filePath));
    res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'text/plain' });
    res.end(content);
    return;
  } catch {}

  try {
    const content = await readFile(join(__dirname, 'public', filePath));
    res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'text/plain' });
    res.end(content);
  } catch {
    // SPA fallback
    try {
      const content = await readFile(join(__dirname, 'dist', 'index.html'));
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end(content);
    } catch {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('Not Found');
    }
  }
};

const server = createHttpServer(requestHandler);
const wss = new WebSocketServer({ server });

function verifyToken(token) {
  try { return jwt.verify(token, JWT_SECRET); }
  catch { return null; }
}

function broadcastToRoom(roomId, message, excludeId = null) {
  const room = rooms.get(roomId);
  if (!room) return;
  const msg = JSON.stringify(message);
  room.participants.forEach((ws, id) => {
    if (id !== excludeId && ws.readyState === 1) ws.send(msg);
  });
}

function sendTo(roomId, participantId, message) {
  const room = rooms.get(roomId);
  if (!room) return;
  const ws = room.participants.get(participantId);
  if (ws && ws.readyState === 1) ws.send(JSON.stringify(message));
}

function cleanupRoom(roomId) {
  const room = rooms.get(roomId);
  if (!room) return;
  if (room.participants.size === 0) {
    if (room.gameInterval) clearInterval(room.gameInterval);
    rooms.delete(roomId);
    console.log(`Room ${roomId} deleted (empty)`);
  }
}

// ─── Game Logic ───

function createPlayer(id, name, colorIndex) {
  return {
    id,
    name,
    color: PLAYER_COLORS[colorIndex % PLAYER_COLORS.length],
    spriteUrl: null,
    scores: [],
    ball: { x: 0, y: 0, vx: 0, vy: 0 },
    sunk: false,
    atRest: true,
    shotCount: 0,
  };
}

function startHole(room) {
  const seed = Date.now() + room.game.holeNumber;
  const terrain = generateTerrain(seed);
  room.game.level = terrain;
  room.game.phase = 'playing';
  room.game.countdown = 0;
  room.game.firstSunkTime = null;
  room.game.holeStartTime = Date.now();
  console.log(`[PHASE] Room ${room.id}: playing hole ${room.game.holeNumber}`);

  // Reset all player balls to tee
  for (const player of Object.values(room.game.players)) {
    player.ball = { x: terrain.teeX, y: terrain.teeY, vx: 0, vy: 0 };
    player.sunk = false;
    player.atRest = true;
    player.shotCount = 0;
  }

  // Broadcast level data (downsample terrain for bandwidth)
  const step = 4;
  const downsampled = [];
  for (let i = 0; i < terrain.heights.length; i += step) {
    downsampled.push(Math.round(terrain.heights[i] * 10) / 10);
  }

  broadcastToRoom(room.id, {
    type: 'game:level',
    level: {
      seed,
      terrain: downsampled,
      terrainStep: step,
      teeX: terrain.teeX,
      teeY: terrain.teeY,
      holeX: terrain.holeX,
      holeY: terrain.holeY,
      width: terrain.width,
    },
    holeNumber: room.game.holeNumber,
    totalHoles: TOTAL_HOLES,
  });
}

function gameTick(roomId) {
  const room = rooms.get(roomId);
  if (!room || !room.game) return;
  const { game } = room;

  if (game.phase === 'playing' || game.phase === 'countdown') {
    const level = game.level;
    if (!level) return;

    // Step physics for all non-sunk players
    for (const player of Object.values(game.players)) {
      if (player.sunk || player.atRest) continue;

      const result = stepBall(player.ball, level.heights, level.holeX, level.holeY, level.width);
      player.ball = result.ball;
      player.atRest = result.atRest;

      if (result.sunk && !player.sunk) {
        player.sunk = true;
        player.atRest = true;
        broadcastToRoom(roomId, {
          type: 'game:sunk',
          playerId: player.id,
          playerName: player.name,
          strokes: player.shotCount,
        });

        // Start countdown if first player to sink
        if (game.phase === 'playing' && !game.firstSunkTime) {
          game.firstSunkTime = Date.now();
          game.phase = 'countdown';
          game.countdown = COUNTDOWN_SECONDS;
        }
      }
    }

    // Max hole timer: if nobody has sunk and time is up, force countdown (already expired)
    if (game.phase === 'playing' && !game.firstSunkTime) {
      const holeElapsed = (Date.now() - game.holeStartTime) / 1000;
      if (holeElapsed >= MAX_HOLE_SECONDS) {
        console.log(`[PHASE] Room ${room.id}: max hole time reached, forcing countdown`);
        game.firstSunkTime = Date.now() - (COUNTDOWN_SECONDS * 1000); // already expired
        game.phase = 'countdown';
        game.countdown = 0;
      }
    }

    // Countdown logic
    if (game.phase === 'countdown') {
      const elapsed = (Date.now() - game.firstSunkTime) / 1000;
      game.countdown = Math.max(0, Math.ceil(COUNTDOWN_SECONDS - elapsed));

      // Check if all players sunk or countdown expired (only consider connected players)
      const activePlayers = Object.values(game.players).filter(p => room.participants.has(p.id));
      const allSunk = activePlayers.length === 0 || activePlayers.every(p => p.sunk);
      if (allSunk || game.countdown <= 0) {
        // Record scores
        for (const player of Object.values(game.players)) {
          player.scores.push(player.sunk ? player.shotCount : player.shotCount + 5); // +5 penalty for not finishing
        }

        game.phase = 'results';
        game.resultsStartTime = Date.now();
        console.log(`[PHASE] Room ${room.id}: results for hole ${game.holeNumber}`);

        broadcastToRoom(roomId, {
          type: 'game:results',
          holeNumber: game.holeNumber,
          scores: Object.fromEntries(
            Object.values(game.players).map(p => [p.id, { name: p.name, strokes: p.scores[p.scores.length - 1], total: p.scores.reduce((a, b) => a + b, 0) }])
          ),
        });
      }
    }

    // Broadcast state at tick rate (only during active play)
    if (game.phase === 'playing' || game.phase === 'countdown') {
      const playerStates = {};
      for (const [id, player] of Object.entries(game.players)) {
        playerStates[id] = {
          id: player.id,
          name: player.name,
          color: player.color,
          spriteUrl: player.spriteUrl,
          ball: player.ball,
          sunk: player.sunk,
          atRest: player.atRest,
          shotCount: player.shotCount,
          scores: player.scores,
        };
      }

      broadcastToRoom(roomId, {
        type: 'game:state',
        phase: game.phase,
        players: playerStates,
        countdown: game.countdown,
        holeNumber: game.holeNumber,
      });
    }
  }

  // Results → next hole or game over (OUTSIDE playing/countdown guard so it always runs)
  if (game.phase === 'results') {
    const elapsed = (Date.now() - game.resultsStartTime) / 1000;
    if (elapsed >= RESULTS_SECONDS) {
      game.holeNumber++;
      if (game.holeNumber > TOTAL_HOLES) {
        game.phase = 'game_over';
        console.log(`[PHASE] Room ${roomId}: game_over`);

        // Calculate final standings
        const standings = Object.values(game.players)
          .map(p => ({ id: p.id, name: p.name, color: p.color, total: p.scores.reduce((a, b) => a + b, 0), scores: p.scores }))
          .sort((a, b) => a.total - b.total);

        broadcastToRoom(roomId, {
          type: 'game:over',
          standings,
        });

        // Stop game loop
        if (room.gameInterval) {
          clearInterval(room.gameInterval);
          room.gameInterval = null;
        }
      } else {
        console.log(`[PHASE] Room ${roomId}: advancing to hole ${game.holeNumber}`);
        startHole(room);
      }
    }
  }
}

// ─── Ski Game Logic ───

function startSki(room) {
  const playerIds = Object.keys(room.game.players);
  const spread = Math.min(60, 400 / Math.max(playerIds.length, 1));

  room.game.ski = {
    cameraY: 0,
    obstacles: [],
    yeti: null,
    obstacleGenY: 800, // start generating obstacles well ahead (give players room to build speed)
    rng: mulberry32(Date.now()),
  };

  playerIds.forEach((id, i) => {
    const player = room.game.players[id];
    player.x = (SKI_COURSE_WIDTH / 2) + (i - (playerIds.length - 1) / 2) * spread;
    player.y = 100;
    player.vx = 0;
    player.vy = SKI_CAMERA_SPEED;
    player.alive = true;
    player.distance = 0;
    player.wipeoutTimer = 0;
    // Assign default sprite if player has none
    if (!player.spriteUrl) {
      player.spriteUrl = DEFAULT_SPRITE_URL;
    }
  });

  room.game.phase = 'playing';

  broadcastToRoom(room.id, {
    type: 'game:ski-start',
    courseWidth: SKI_COURSE_WIDTH,
  });
}

function generateObstacleBand(ski, y) {
  const rng = ski.rng;
  const count = 1 + Math.floor(rng() * 2); // 1-2 obstacles per band (fewer)
  for (let i = 0; i < count; i++) {
    const roll = rng();
    let type, w, h;
    if (roll < 0.35) {
      type = 'tree'; w = 90; h = 90; // 3x bigger trees
    } else if (roll < 0.70) {
      type = 'rock'; w = 25; h = 25;
    } else {
      type = 'jump'; w = 40; h = 20;
    }
    ski.obstacles.push({
      type,
      x: 40 + rng() * (SKI_COURSE_WIDTH - 80),
      y: y + rng() * SKI_OBSTACLE_BAND,
      w, h,
    });
  }
}

function skiTick(roomId) {
  const room = rooms.get(roomId);
  if (!room || !room.game || room.game.phase !== 'playing') return;
  const { game } = room;
  const ski = game.ski;
  if (!ski) return;

  // Constant camera scroll
  ski.cameraY += SKI_CAMERA_SPEED;

  // Step physics for each player (no elimination)
  for (const player of Object.values(game.players)) {
    if (!player.alive) continue;

    if (player.wipeoutTimer > 0) {
      player.wipeoutTimer--;
      // During wipeout, drift at camera speed, bleed off lateral
      player.vy = SKI_CAMERA_SPEED;
      player.vx *= 0.9;
      player.x += player.vx;
      player.y += player.vy;
    } else {
      // Lateral drag
      player.vx *= SKI_LATERAL_DRAG;

      // Clamp lateral speed
      if (player.vx > SKI_MAX_LATERAL_SPEED) player.vx = SKI_MAX_LATERAL_SPEED;
      if (player.vx < -SKI_MAX_LATERAL_SPEED) player.vx = -SKI_MAX_LATERAL_SPEED;

      // Move
      player.x += player.vx;
      player.y += player.vy;

      // Clamp to course bounds
      if (player.x < 0) { player.x = 0; player.vx = Math.abs(player.vx) * 0.5; }
      if (player.x > SKI_COURSE_WIDTH) { player.x = SKI_COURSE_WIDTH; player.vx = -Math.abs(player.vx) * 0.5; }
    }

    // Clamp player to stay on screen (never go off top or bottom)
    const topBound = ski.cameraY + 40;
    const bottomBound = ski.cameraY + CANVAS_HEIGHT - 40;
    if (player.y < topBound) {
      player.y = topBound;
      player.vy = SKI_CAMERA_SPEED;
    }
    if (player.y > bottomBound) {
      player.y = bottomBound;
      player.vy = SKI_CAMERA_SPEED;
    }

    player.distance = Math.floor(player.y);
  }

  // Generate obstacles ahead of camera
  while (ski.obstacleGenY < ski.cameraY + CANVAS_HEIGHT + 400) {
    generateObstacleBand(ski, ski.obstacleGenY);
    ski.obstacleGenY += SKI_OBSTACLE_BAND;
  }

  // Collision detection
  const collisionRange = CANVAS_HEIGHT * 1.5;
  for (const player of Object.values(game.players)) {
    if (!player.alive || player.wipeoutTimer > 0) continue;

    for (const obs of ski.obstacles) {
      // Only check nearby obstacles
      if (Math.abs(obs.y - player.y) > collisionRange) continue;

      // AABB overlap (player hitbox ~10x10 centered — half-size player)
      const pw = 10, ph = 10;
      const px = player.x - pw / 2, py = player.y - ph / 2;
      const ox = obs.x - obs.w / 2, oy = obs.y - obs.h / 2;

      if (px < ox + obs.w && px + pw > ox && py < oy + obs.h && py + ph > oy) {
        if (obs.type === 'jump') {
          // Jump ramp: boost speed
          player.vy += 5;
          if (player.vy > SKI_MAX_SPEED) player.vy = SKI_MAX_SPEED;
        } else {
          // Tree or rock: wipeout
          player.wipeoutTimer = SKI_WIPEOUT_TICKS;
          player.vx = 0;
          player.vy = 1;
        }
        // Remove obstacle after collision to prevent repeated hits
        obs.hit = true;
      }
    }
  }

  // Clean up hit obstacles
  ski.obstacles = ski.obstacles.filter(o => !o.hit);

  // Prune obstacles far behind camera
  ski.obstacles = ski.obstacles.filter(o => o.y > ski.cameraY - 200);

  // Yeti logic
  const maxDistance = Math.max(...Object.values(game.players).filter(p => p.alive).map(p => p.distance));
  if (maxDistance > SKI_YETI_SPAWN && !ski.yeti) {
    ski.yeti = { x: SKI_COURSE_WIDTH / 2, y: ski.cameraY + SKI_YETI_SPAWN_OFFSET };
    console.log(`[SKI] Yeti spawned!`);
  }

  if (ski.yeti) {
    const aliveNow = Object.values(game.players).filter(p => p.alive);
    if (aliveNow.length > 0) {
      // Find nearest alive player
      let nearest = aliveNow[0];
      let nearestDist = Infinity;
      for (const p of aliveNow) {
        const d = Math.sqrt((p.x - ski.yeti.x) ** 2 + (p.y - ski.yeti.y) ** 2);
        if (d < nearestDist) { nearest = p; nearestDist = d; }
      }

      // Move toward nearest player
      const yetiSpeed = SKI_YETI_SPEED;
      const dx = nearest.x - ski.yeti.x;
      const dy = nearest.y - ski.yeti.y;
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist > 0) {
        ski.yeti.x += (dx / dist) * yetiSpeed;
        ski.yeti.y += (dy / dist) * yetiSpeed;
      }

      // Check if yeti catches a player
      for (const p of aliveNow) {
        const d = Math.sqrt((p.x - ski.yeti.x) ** 2 + (p.y - ski.yeti.y) ** 2);
        if (d < 40) {
          p.alive = false;
          console.log(`[SKI] ${p.name} caught by the yeti!`);
        }
      }
    }
  }

  // Win condition: distance limit only
  if (maxDistance > SKI_DISTANCE_LIMIT) {
    endSkiGame(room);
    return;
  }

  // Broadcast state
  const visibleObstacles = ski.obstacles.filter(o =>
    o.y > ski.cameraY - 100 && o.y < ski.cameraY + CANVAS_HEIGHT + 200
  );

  const playerStates = {};
  for (const [id, player] of Object.entries(game.players)) {
    playerStates[id] = {
      id: player.id,
      x: player.x,
      y: player.y,
      vx: player.vx,
      vy: player.vy,
      alive: player.alive,
      distance: player.distance,
      wipeoutTimer: player.wipeoutTimer,
      name: player.name,
      color: player.color,
      spriteUrl: player.spriteUrl,
    };
  }

  broadcastToRoom(roomId, {
    type: 'game:ski-state',
    players: playerStates,
    obstacles: visibleObstacles.map(o => ({ type: o.type, x: o.x, y: o.y })),
    yeti: ski.yeti ? { x: ski.yeti.x, y: ski.yeti.y } : null,
    cameraY: ski.cameraY,
  });
}

function endSkiGame(room) {
  room.game.phase = 'game_over';

  const standings = Object.values(room.game.players)
    .map(p => ({ id: p.id, name: p.name, color: p.color, distance: p.distance }))
    .sort((a, b) => b.distance - a.distance); // higher distance = better

  broadcastToRoom(room.id, {
    type: 'game:ski-over',
    standings,
  });

  if (room.gameInterval) {
    clearInterval(room.gameInterval);
    room.gameInterval = null;
  }

  console.log(`[SKI] Game over in room ${room.id}`);
}

// ─── WebSocket Handler ───

wss.on('connection', (ws, req) => {
  const ip = req.socket.remoteAddress;
  const now = Date.now();
  const attempts = connectionAttempts.get(ip) || [];
  const recent = attempts.filter(t => now - t < RATE_LIMIT_WINDOW);
  if (recent.length >= MAX_CONNECTIONS_PER_WINDOW) {
    ws.close(4029, 'Rate limit exceeded');
    return;
  }
  recent.push(now);
  connectionAttempts.set(ip, recent);

  let user = null;
  let heartbeatInterval = null;

  function startHeartbeat() {
    heartbeatInterval = setInterval(() => {
      if (ws.readyState === ws.OPEN) ws.send(JSON.stringify({ type: 'ping' }));
    }, 30000);
  }

  ws.on('message', (data) => {
    let message;
    try { message = JSON.parse(data.toString()); }
    catch { ws.send(JSON.stringify({ type: 'error', error: 'Invalid JSON' })); return; }

    const { type } = message;

    if (!['pong', 'game:state'].includes(type)) {
      console.log(`[MSG] ${user?.username || '?'}: ${type}`);
    }

    if (type === 'pong') return;

    // ── Join ──
    if (type === 'join') {
      user = verifyToken(message.token);
      if (!user) {
        ws.send(JSON.stringify({ type: 'error', error: 'Invalid token' }));
        ws.close(4001, 'Unauthorized');
        return;
      }

      const { roomId, id, username, role } = user;

      if (!rooms.has(roomId)) {
        rooms.set(roomId, {
          id: roomId,
          participants: new Map(),
          spriteUrls: {},  // stored at room level so they survive game start
          game: null,
        });
      }

      const room = rooms.get(roomId);

      if (room.participants.size >= MAX_PLAYERS && !room.participants.has(id)) {
        ws.send(JSON.stringify({ type: 'error', error: `Room full (max ${MAX_PLAYERS})` }));
        ws.close(4003, 'Room full');
        return;
      }

      ws.playerId = id;
      ws.username = username;
      ws.roomId = roomId;
      ws.role = role;
      room.participants.set(id, ws);

      // If game exists, add player to it (or re-add on reconnect)
      if (room.game && !room.game.players[id] && role !== 'host') {
        const colorIdx = Object.keys(room.game.players).length;
        const player = createPlayer(id, username, colorIdx);
        if (room.spriteUrls && room.spriteUrls[id]) {
          player.spriteUrl = room.spriteUrls[id];
        }
        room.game.players[id] = player;
        if (room.game.level) {
          room.game.players[id].ball = {
            x: room.game.level.teeX,
            y: room.game.level.teeY,
            vx: 0, vy: 0,
          };
          // Backfill scores for holes already played
          for (let h = 1; h < room.game.holeNumber; h++) {
            room.game.players[id].scores.push(0); // 0 = didn't play
          }
        }
      }

      // Build player list for lobby
      const playerList = [];
      room.participants.forEach((pws, pid) => {
        playerList.push({ id: pid, name: pws.username, role: pws.role });
      });

      ws.send(JSON.stringify({
        type: 'joined',
        playerId: id,
        roomId,
        role,
        players: playerList,
        gamePhase: room.game?.phase || 'lobby',
      }));

      // Send current level + state to mid-game joiners so they can start playing
      if (room.game && room.game.level && room.game.phase !== 'lobby') {
        const level = room.game.level;
        const step = 4;
        const downsampled = [];
        for (let i = 0; i < level.heights.length; i += step) {
          downsampled.push(Math.round(level.heights[i] * 10) / 10);
        }
        ws.send(JSON.stringify({
          type: 'game:level',
          level: {
            seed: 0,
            terrain: downsampled,
            terrainStep: step,
            teeX: level.teeX,
            teeY: level.teeY,
            holeX: level.holeX,
            holeY: level.holeY,
            width: level.width,
          },
          holeNumber: room.game.holeNumber,
          totalHoles: TOTAL_HOLES,
        }));
      }

      broadcastToRoom(roomId, {
        type: 'player:joined',
        player: { id, name: username, role },
      }, id);

      console.log(`${username} (${role}) joined room ${roomId}. Total: ${room.participants.size}`);
      startHeartbeat();
      return;
    }

    if (!user) {
      ws.send(JSON.stringify({ type: 'error', error: 'Not authenticated' }));
      return;
    }

    const room = rooms.get(user.roomId);
    if (!room) {
      ws.send(JSON.stringify({ type: 'error', error: 'Room not found' }));
      return;
    }

    switch (type) {
      // ── Host starts game ──
      case 'game:start': {
        if (user.role !== 'host') {
          ws.send(JSON.stringify({ type: 'error', error: 'Only host can start' }));
          break;
        }
        if (room.game && room.game.phase !== 'lobby' && room.game.phase !== 'game_over') {
          ws.send(JSON.stringify({ type: 'error', error: 'Game already in progress' }));
          break;
        }

        const gameMode = message.mode || 'ski';
        const testMode = message.testMode === true;
        const testUserName = typeof message.testUserName === 'string' && message.testUserName.trim()
          ? message.testUserName.trim()
          : 'test';

        // Initialize game
        room.game = {
          phase: 'lobby',
          gameMode,
          holeNumber: 1,
          players: {},
          level: null,
          countdown: 0,
          firstSunkTime: null,
          resultsStartTime: null,
        };

        // Add all current participants as players
        let colorIdx = 0;
        room.participants.forEach((pws, pid) => {
          if (pws.role !== 'host') {
            const player = createPlayer(pid, pws.username, colorIdx++);
            if (room.spriteUrls && room.spriteUrls[pid]) {
              player.spriteUrl = room.spriteUrls[pid];
            }
            room.game.players[pid] = player;
          }
        });

        if (Object.keys(room.game.players).length === 0 && gameMode === 'ski' && testMode) {
          const testPlayer = createPlayer(`${user.id}-test`, testUserName, 0);
          testPlayer.spriteUrl = getLatestGeneratedSpriteUrl();
          room.game.players[testPlayer.id] = testPlayer;
        }

        if (Object.keys(room.game.players).length === 0) {
          ws.send(JSON.stringify({ type: 'error', error: 'No players have joined' }));
          room.game = null;
          break;
        }

        if (gameMode === 'ski') {
          // Start ski mode
          startSki(room);
          room.gameInterval = setInterval(() => skiTick(room.id), TICK_INTERVAL);
          console.log(`Ski game started in room ${room.id} with ${Object.keys(room.game.players).length} players`);
        } else {
          // Start golf mode
          startHole(room);
          room.gameInterval = setInterval(() => gameTick(room.id), TICK_INTERVAL);
          console.log(`Golf game started in room ${room.id} with ${Object.keys(room.game.players).length} players`);
        }
        break;
      }

      // ── Player shot input ──
      case 'game:input': {
        if (!room.game || (room.game.phase !== 'playing' && room.game.phase !== 'countdown')) break;
        const player = room.game.players[user.id];
        if (!player || player.sunk || !player.atRest) break;

        const { dx, dy, power } = message;
        const clampedPower = Math.min(Math.max(0, power), MAX_POWER);

        // Normalize direction and apply power
        const len = Math.sqrt(dx * dx + dy * dy);
        if (len === 0) break;

        player.ball.vx = (dx / len) * clampedPower;
        player.ball.vy = (dy / len) * clampedPower;
        player.atRest = false;
        player.shotCount++;

        // CHAOS: blast nearby balls in random directions
        const BLAST_RADIUS = 80;
        const BLAST_POWER_MIN = 8;
        const BLAST_POWER_MAX = 25;
        for (const other of Object.values(room.game.players)) {
          if (other.id === player.id || other.sunk) continue;
          const distX = other.ball.x - player.ball.x;
          const distY = other.ball.y - player.ball.y;
          const dist = Math.sqrt(distX * distX + distY * distY);
          if (dist < BLAST_RADIUS) {
            const angle = Math.random() * Math.PI * 2;
            const blastPower = BLAST_POWER_MIN + Math.random() * (BLAST_POWER_MAX - BLAST_POWER_MIN);
            other.ball.vx = Math.cos(angle) * blastPower;
            other.ball.vy = Math.sin(angle) * blastPower - 5; // slight upward bias for fun
            other.atRest = false;
            console.log(`[CHAOS] ${player.name}'s shot blasted ${other.name}!`);
            broadcastToRoom(room.id, {
              type: 'game:chaos',
              blasterId: player.id,
              blasterName: player.name,
              victimId: other.id,
              victimName: other.name,
            });
          }
        }

        console.log(`[SHOT] ${player.name}: power=${clampedPower.toFixed(1)}, dx=${dx.toFixed(2)}, dy=${dy.toFixed(2)}`);
        break;
      }

      // ── Ski player steering input ──
      case 'game:ski-input': {
        if (!room.game || room.game.gameMode !== 'ski' || room.game.phase !== 'playing') break;
        // In test mode, the host controls the test player (ID is `${user.id}-test`)
        const skiPlayer = room.game.players[user.id] || room.game.players[`${user.id}-test`];
        if (!skiPlayer || !skiPlayer.alive || skiPlayer.wipeoutTimer > 0) break;

        const sdxRaw = Number(message.dx);
        const sdx = Number.isFinite(sdxRaw) ? Math.max(-1, Math.min(1, sdxRaw)) : 0;
        const sdyRaw = Number(message.dy);
        const sdy = Number.isFinite(sdyRaw) ? Math.max(-1, Math.min(1, sdyRaw)) : 0;
        skiPlayer.vx += sdx * SKI_IMPULSE_SCALE;
        skiPlayer.vy += sdy * SKI_VERTICAL_IMPULSE_SCALE;
        // Clamp vertical speed to camera speed +/- variance
        const minVy = SKI_CAMERA_SPEED - SKI_SPEED_VARIANCE;
        const maxVy = SKI_CAMERA_SPEED + SKI_SPEED_VARIANCE;
        if (skiPlayer.vy < minVy) skiPlayer.vy = minVy;
        if (skiPlayer.vy > maxVy) skiPlayer.vy = maxVy;
        break;
      }

      // ── Host requests next game ──
      case 'game:restart': {
        if (user.role !== 'host') break;
        if (room.game) {
          if (room.gameInterval) clearInterval(room.gameInterval);
          room.game = null;
        }
        broadcastToRoom(room.id, { type: 'game:lobby' });
        break;
      }

      // ── Sprite ready notification ──
      case 'player:sprite': {
        // Store at room level so it persists even if game hasn't started
        room.spriteUrls = room.spriteUrls || {};
        room.spriteUrls[user.id] = message.spriteUrl;
        // Also store on active game player if game is running
        if (room.game && room.game.players[user.id]) {
          room.game.players[user.id].spriteUrl = message.spriteUrl;
        }
        broadcastToRoom(room.id, {
          type: 'player:sprite',
          playerId: user.id,
          spriteUrl: message.spriteUrl,
        });
        break;
      }

      default:
        ws.send(JSON.stringify({ type: 'error', error: `Unknown type: ${type}` }));
    }
  });

  ws.on('close', () => {
    if (heartbeatInterval) clearInterval(heartbeatInterval);
    if (!user) return;
    const room = rooms.get(user.roomId);
    if (!room) return;
    room.participants.delete(user.id);
    // Mark disconnected player as sunk so they don't block progression
    if (room.game && room.game.players[user.id]) {
      const player = room.game.players[user.id];
      player.sunk = true;
      player.atRest = true;
      console.log(`[DISCONNECT] ${user.username} marked as sunk in room ${user.roomId}`);
    }
    broadcastToRoom(user.roomId, { type: 'player:left', playerId: user.id, playerName: user.username });
    console.log(`${user.username} left room ${user.roomId}`);
    cleanupRoom(user.roomId);
  });

  ws.on('error', (err) => console.error('WS error:', err.message));
});

// ─── Graceful shutdown ───

function shutdown() {
  wss.close();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1000);
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

server.listen(PORT, () => {
  console.log(`
╔═══════════════════════════════════════════════════╗
║  X Unofficial DF Ski Trip 2026                                ║
╠═══════════════════════════════════════════════════╣
║  Server:    http://localhost:${PORT}                ║
║  WebSocket: ws://localhost:${PORT}                  ║
╠═══════════════════════════════════════════════════╣
║  Host:       /#/host                              ║
║  Join:       /#/join/<ROOM_CODE>                  ║
╚═══════════════════════════════════════════════════╝
  `);
});
