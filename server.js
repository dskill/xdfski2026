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
const HEARTBEAT_INTERVAL_MS = 15000;
const STALE_CONNECTION_MS = 45000;
const DISCONNECT_GRACE_MS = 5000;
const MAX_POWER = 180;
const GRAVITY = 0.6;
const BOUNCE_DAMPING = 0.45;
const FRICTION = 0.98;
const REST_THRESHOLD = 0.5;
const BALL_RADIUS = 8;
const HOLE_RADIUS = 16;

// ─── Ski Mode Constants ───
const SKI_CAMERA_SPEED = 18;         // constant downhill camera scroll per tick (2.25x)
const SKI_MAX_LATERAL_SPEED = 35;    // max left/right speed from full analog tilt (2.5x)
const SKI_SPEED_VARIANCE = 10;       // how much faster/slower than camera player can go (2.5x)
const SKI_LERP = 0.7;               // smoothing factor — near-instant response (2x)
const SKI_WIPEOUT_TICKS = 25;
const SKI_COURSE_WIDTH = 1920;
const SKI_OBSTACLE_BAND = 400;
const SKI_GAME_DURATION = 60 * 30;   // 1 minute at 30 ticks/sec = 1800 ticks
const SKI_YETI_LEAD_TIME = 15 * 30;  // yeti appears 15 seconds before end
const SKI_YETI_SPEED = 30;
const SKI_YETI_SPAWN_OFFSET = 120;
const SKI_CRASH_PENALTY = 50;        // points lost per crash
const SKI_TRICK_TICKS = 30;          // duration of trick animation after jump
const SKI_TRICK_POINTS = 100;        // points earned per trick
const SKI_SNOWBALL_SPEED = 40;       // snowball travel speed per tick (2.2x)
const SKI_SNOWBALL_LIFETIME = 90;    // 3 seconds at 30 ticks/sec
const SKI_SNOWBALL_COOLDOWN = 60;    // 2 seconds at 30 ticks/sec
const SKI_SNOWBALL_RADIUS = 15;      // collision radius
const SKI_SNOWBALL_HIT_POINTS = 75;  // points awarded to thrower on hit
const SKI_FOOD_POINTS = 150;         // points for collecting food
// Player sprite is ~512x512 per frame at SKIER_SCALE 0.26 → ~133x133 on screen
// Use a hitbox slightly smaller than visual for fair gameplay
const SKI_PLAYER_HB_W = 80;         // player hitbox width (bottom-center anchored)
const SKI_PLAYER_HB_H = 100;        // player hitbox height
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
    const prompt = `Create a pixel art character sprite sheet for a 2D downhill skiing game (like SkiFree).
Create a horizontal sprite sheet with exactly 4 frames, each 64x64 pixels (total image: 256x64).
The character FACES THE VIEWER (front-facing) — we see their face, chest, and the front of their skis.

Frame 1 (leftmost): Skiing straight toward the viewer — skis parallel, body facing forward, symmetrical pose
Frame 2: Skiing to THEIR LEFT (viewer's right) — body and skis angled so the character moves to the LEFT side of the frame, leaning into the turn
Frame 3: Skiing to THEIR RIGHT (viewer's left) — body and skis angled so the character moves to the RIGHT side of the frame, leaning into the turn
Frame 4 (rightmost): TRICK POSE — the character doing a wild celebratory pose with arms raised while airborne on skis

CRITICAL: The character must ALWAYS face the viewer (we see their face/goggles in every frame). They are skiing TOWARD the camera. Do NOT show the character's back.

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
          generationConfig: {
            responseModalities: ['IMAGE'],
            imageConfig: { imageSize: '512px' },
          },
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
        const { selfieDataUrl, playerId, clothingDescription, trickDescription } = JSON.parse(body);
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

        const trickMove = (trickDescription && trickDescription.trim()) ? trickDescription.trim() : 'a wild celebratory pose with arms raised';

        let prompt = `You are an UNHINGED pixel art character designer. Transform this selfie into the WILDEST, most CREATIVE ski character you can imagine. Go absolutely nuts with the interpretation.

USE THE PHOTO AS LOOSE INSPIRATION — capture the vibe, energy, and general look, but feel free to turn them into: a skeleton shredding powder, a robot with jet-ski boots, an emoji come to life, a food item on skis, a superhero, a pirate, a dragon in ski goggles, a sentient pizza slice, whatever fits the person's energy. BE CREATIVE. Be funny. Be unexpected. But they MUST be on skis.

Create a horizontal sprite sheet with exactly 4 frames, each 64x64 pixels (total image: 256x64).
The character FACES THE VIEWER (front-facing) — we see their face, chest, and the front of their skis.

Frame 1 (leftmost): Skiing straight toward the viewer — skis parallel, body facing forward
Frame 2: Skiing to THEIR LEFT (viewer's right) — body and skis angled left, leaning into the turn
Frame 3: Skiing to THEIR RIGHT (viewer's left) — body and skis angled right, leaning into the turn
Frame 4 (rightmost): TRICK POSE — the character doing "${trickMove}" while airborne on skis. This should be dramatic and expressive!

CRITICAL: The character must ALWAYS face the viewer (we see their face in every frame). They are skiing TOWARD the camera. Do NOT show the character's back.

Style: 16-bit retro pixel art, bright vibrant colors, clean outlines, solid pure white (#FFFFFF) background.
Output ONLY the sprite sheet image, no text.`;
        if (clothingDescription && clothingDescription.trim()) {
          prompt += `\nClothing/style hints: ${clothingDescription.trim()}`;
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
                imageConfig: { imageSize: '512px' },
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
  const hasPendingDisconnects = room.pendingDisconnects && room.pendingDisconnects.size > 0;
  if (room.participants.size === 0 && !hasPendingDisconnects) {
    if (room.gameInterval) clearInterval(room.gameInterval);
    if (room.pendingDisconnects) {
      room.pendingDisconnects.forEach(timeoutId => clearTimeout(timeoutId));
      room.pendingDisconnects.clear();
    }
    rooms.delete(roomId);
    console.log(`Room ${roomId} deleted (empty)`);
  }
}

function isConnectedRacePlayer(room, playerId) {
  return room.participants.has(playerId) || playerId.endsWith('-test');
}

function cancelPendingDisconnect(room, playerId) {
  if (!room.pendingDisconnects) return;
  const pending = room.pendingDisconnects.get(playerId);
  if (pending) {
    clearTimeout(pending);
    room.pendingDisconnects.delete(playerId);
  }
}

function removePlayerFromGame(room, playerId, reason = 'drop') {
  if (!room.game || !room.game.players[playerId]) return false;
  delete room.game.players[playerId];
  console.log(`[PLAYER] Removed ${playerId} from active game in room ${room.id} (${reason})`);
  return true;
}

function scheduleDisconnectRemoval(room, user) {
  if (!room.pendingDisconnects) room.pendingDisconnects = new Map();
  cancelPendingDisconnect(room, user.id);
  const timeoutId = setTimeout(() => {
    const latestRoom = rooms.get(user.roomId);
    if (!latestRoom) return;
    latestRoom.pendingDisconnects?.delete(user.id);
    if (latestRoom.participants.has(user.id)) return;
    removePlayerFromGame(latestRoom, user.id, 'disconnect-timeout');
    broadcastToRoom(user.roomId, { type: 'player:left', playerId: user.id, playerName: user.username });
    cleanupRoom(user.roomId);
  }, DISCONNECT_GRACE_MS);
  room.pendingDisconnects.set(user.id, timeoutId);
}

function addPlayerToExistingGame(room, id, username) {
  if (!room.game || room.game.players[id]) return null;
  if (room.game.phase === 'game_over') return null;

  const colorIdx = Object.keys(room.game.players).length;
  const player = createPlayer(id, username, colorIdx);
  if (room.spriteUrls && room.spriteUrls[id]) {
    player.spriteUrl = room.spriteUrls[id];
  }
  room.game.players[id] = player;

  if (room.game.gameMode === 'ski' && room.game.ski && room.game.phase === 'playing') {
    const ski = room.game.ski;
    const spread = 60;
    player.x = (SKI_COURSE_WIDTH / 2) + (Math.random() - 0.5) * spread;
    player.y = ski.cameraY + CANVAS_HEIGHT / 2;
    player.vx = 0;
    player.vy = SKI_CAMERA_SPEED;
    player.targetVx = 0;
    player.targetVy = SKI_CAMERA_SPEED;
    player.alive = true;
    player.distance = 0;
    player.wipeoutTimer = 0;
    player.score = 0;
    player.trickTimer = 0;
    player.snowballCooldown = 0;
    player.aimDx = 0;
    player.aimDy = 0;
    if (!player.spriteUrl) {
      player.spriteUrl = DEFAULT_SPRITE_URL;
    }
  } else if (room.game.level) {
    player.ball = {
      x: room.game.level.teeX,
      y: room.game.level.teeY,
      vx: 0,
      vy: 0,
    };
    const playedHoles = room.game.holeNumber - 1 + (room.game.phase === 'results' ? 1 : 0);
    for (let h = 0; h < playedHoles; h++) {
      player.scores.push(0); // 0 = joined after hole completion
    }
  }

  return player;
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

    const activePlayers = Object.values(game.players).filter(p => room.participants.has(p.id));

    // Step physics for all connected non-sunk players
    for (const player of Object.values(game.players)) {
      if (!room.participants.has(player.id)) continue;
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

    // If everyone dropped, fast-forward this hole so race flow stays alive.
    if (game.phase === 'playing' && activePlayers.length === 0) {
      game.firstSunkTime = Date.now() - (COUNTDOWN_SECONDS * 1000);
      game.phase = 'countdown';
      game.countdown = 0;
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
      const stillActivePlayers = Object.values(game.players).filter(p => room.participants.has(p.id));
      const allSunk = stillActivePlayers.length === 0 || stillActivePlayers.every(p => p.sunk);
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
        if (!room.participants.has(id)) continue;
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
    snowballs: [],
    yeti: null,
    yetiState: 'idle', // 'idle' | 'chasing' | 'fleeing'
    yetiTarget: null,
    obstacleGenY: 800,
    rng: mulberry32(Date.now()),
    tickCount: 0,
  };

  playerIds.forEach((id, i) => {
    const player = room.game.players[id];
    player.x = (SKI_COURSE_WIDTH / 2) + (i - (playerIds.length - 1) / 2) * spread;
    player.y = 100;
    player.vx = 0;
    player.vy = SKI_CAMERA_SPEED;
    player.targetVx = 0;
    player.targetVy = SKI_CAMERA_SPEED;
    player.alive = true;
    player.distance = 0;
    player.wipeoutTimer = 0;
    player.score = 0;
    player.trickTimer = 0;  // > 0 means doing a trick (from jump)
    player.snowballCooldown = 0;
    player.aimDx = 0;
    player.aimDy = 0;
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

const FOOD_TYPES = ['lasagna', 'enchilada', 'sushi'];

function generateObstacleBand(ski, y) {
  const rng = ski.rng;
  const count = 1 + Math.floor(rng() * 3); // 1-3 obstacles per band
  for (let i = 0; i < count; i++) {
    const roll = rng();
    let type, w, h, subtype;
    if (roll < 0.35) {
      type = 'tree'; w = 90; h = 90;
    } else if (roll < 0.55) {
      type = 'rock'; w = 25; h = 25;
    } else if (roll < 0.80) {
      type = 'food'; w = 90; h = 90;
      subtype = FOOD_TYPES[Math.floor(rng() * FOOD_TYPES.length)];
    } else {
      type = 'jump'; w = 140; h = 140;
    }
    ski.obstacles.push({
      type,
      x: 40 + rng() * (SKI_COURSE_WIDTH - 80),
      y: y + rng() * SKI_OBSTACLE_BAND,
      w, h,
      subtype: subtype || undefined,
    });
  }
}

function skiTick(roomId) {
  const room = rooms.get(roomId);
  if (!room || !room.game || room.game.phase !== 'playing') return;
  const { game } = room;
  const ski = game.ski;
  if (!ski) return;

  // Tick counter and time remaining
  ski.tickCount++;
  const timeRemaining = Math.max(0, SKI_GAME_DURATION - ski.tickCount);

  // Constant camera scroll
  ski.cameraY += SKI_CAMERA_SPEED;

  // Step physics for each player
  for (const player of Object.values(game.players)) {
    if (!isConnectedRacePlayer(room, player.id)) continue;
    if (!player.alive) continue;

    // Tick down timers
    if (player.trickTimer > 0) player.trickTimer--;
    if (player.snowballCooldown > 0) player.snowballCooldown--;

    if (player.wipeoutTimer > 0) {
      player.wipeoutTimer--;
      player.vy = SKI_CAMERA_SPEED;
      player.vx *= 0.9;
      player.targetVx = 0;
      player.targetVy = SKI_CAMERA_SPEED;
    } else {
      // Smoothly lerp velocity toward target
      player.vx += (player.targetVx - player.vx) * SKI_LERP;
      player.vy += (player.targetVy - player.vy) * SKI_LERP;
    }

    // Move
    player.x += player.vx;
    player.y += player.vy;

    // Clamp to course bounds
    if (player.x < 0) { player.x = 0; player.vx = 0; }
    if (player.x > SKI_COURSE_WIDTH) { player.x = SKI_COURSE_WIDTH; player.vx = 0; }

    // Clamp player to stay on screen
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
    if (!isConnectedRacePlayer(room, player.id)) continue;
    if (!player.alive || player.wipeoutTimer > 0) continue;

    for (const obs of ski.obstacles) {
      if (Math.abs(obs.y - player.y) > collisionRange) continue;

      const pw = SKI_PLAYER_HB_W, ph = SKI_PLAYER_HB_H;
      const px = player.x - pw / 2, py = player.y - ph;
      const ox = obs.x - obs.w / 2, oy = obs.y - obs.h / 2;

      if (px < ox + obs.w && px + pw > ox && py < oy + obs.h && py + ph > oy) {
        if (obs.type === 'jump') {
          if (player.trickTimer <= 0) {
            player.trickTimer = SKI_TRICK_TICKS;
            player.score += SKI_TRICK_POINTS;
          }
        } else if (obs.type === 'food') {
          // Food: collect for points (no wipeout)
          player.score += SKI_FOOD_POINTS;
        } else {
          // Tree or rock: wipeout + point penalty
          player.wipeoutTimer = SKI_WIPEOUT_TICKS;
          player.vx = 0;
          player.vy = SKI_CAMERA_SPEED;
          player.score = Math.max(0, player.score - SKI_CRASH_PENALTY);
        }
        obs.hit = true;
      }
    }
  }

  // Clean up hit obstacles
  ski.obstacles = ski.obstacles.filter(o => !o.hit);

  // Prune obstacles far behind camera
  ski.obstacles = ski.obstacles.filter(o => o.y > ski.cameraY - 200);

  // ── Player-player collision (bounce off each other) ──
  const activePlayers = Object.values(game.players).filter(
    p => isConnectedRacePlayer(room, p.id) && p.alive && p.wipeoutTimer <= 0
  );
  for (let i = 0; i < activePlayers.length; i++) {
    for (let j = i + 1; j < activePlayers.length; j++) {
      const a = activePlayers[i];
      const b = activePlayers[j];
      const dx = a.x - b.x;
      const dy = a.y - b.y;
      const dist = Math.sqrt(dx * dx + dy * dy);
      const minDist = SKI_PLAYER_HB_W + 10; // collision distance based on hitbox
      if (dist < minDist && dist > 0) {
        const nx = dx / dist;
        const ny = dy / dist;
        // Hard push apart so they can't overlap
        const overlap = minDist - dist;
        a.x += nx * overlap * 0.5;
        a.y += ny * overlap * 0.5;
        b.x -= nx * overlap * 0.5;
        b.y -= ny * overlap * 0.5;
        // Override target velocities so lerp doesn't eat the bounce
        const bounceForce = 20;
        a.targetVx = a.targetVx + nx * bounceForce;
        a.targetVy = a.targetVy + ny * bounceForce;
        b.targetVx = b.targetVx - nx * bounceForce;
        b.targetVy = b.targetVy - ny * bounceForce;
        a.vx += nx * bounceForce;
        a.vy += ny * bounceForce;
        b.vx -= nx * bounceForce;
        b.vy -= ny * bounceForce;
      }
    }
  }

  // ── Snowball physics ──
  for (let i = ski.snowballs.length - 1; i >= 0; i--) {
    const sb = ski.snowballs[i];
    sb.x += sb.vx;
    sb.y += sb.vy;
    sb.lifetime--;

    // Remove if expired or off-screen
    if (sb.lifetime <= 0 || sb.x < -50 || sb.x > SKI_COURSE_WIDTH + 50
        || sb.y < ski.cameraY - 200 || sb.y > ski.cameraY + CANVAS_HEIGHT + 200) {
      ski.snowballs.splice(i, 1);
      continue;
    }

    // Check collision vs all players (skip owner and wiped-out players)
    let hit = false;
    for (const player of Object.values(game.players)) {
      if (!isConnectedRacePlayer(room, player.id)) continue;
      if (!player.alive || player.id === sb.ownerId) continue;
      if (player.wipeoutTimer > 0) continue;

      // Same player bounding box as obstacle collision, expanded by snowball radius
      const pw = SKI_PLAYER_HB_W + SKI_SNOWBALL_RADIUS * 2;
      const ph = SKI_PLAYER_HB_H + SKI_SNOWBALL_RADIUS * 2;
      const px = player.x - pw / 2, py = player.y - ph + SKI_SNOWBALL_RADIUS;
      // Swept check: current pos, previous pos, midpoint (speed=40 can skip boxes)
      const prevSbX = sb.x - sb.vx, prevSbY = sb.y - sb.vy;
      const midX = (sb.x + prevSbX) / 2, midY = (sb.y + prevSbY) / 2;
      const inAABB = (sx, sy) => sx >= px && sx <= px + pw && sy >= py && sy <= py + ph;
      if (inAABB(sb.x, sb.y) || inAABB(prevSbX, prevSbY) || inAABB(midX, midY)) {
        // Hit! Wipeout target, award points to thrower
        player.wipeoutTimer = SKI_WIPEOUT_TICKS;
        player.vx = 0;
        player.vy = SKI_CAMERA_SPEED;
        player.score = Math.max(0, player.score - SKI_CRASH_PENALTY);

        const thrower = game.players[sb.ownerId];
        if (thrower) {
          thrower.score += SKI_SNOWBALL_HIT_POINTS;
        }

        sb.hitX = sb.x;
        sb.hitY = sb.y;
        hit = true;
        break;
      }
    }

    if (hit) {
      ski.snowballs.splice(i, 1);
    }
  }

  // Yeti logic — spawns once, 15s before end, knocks over closest player then flees
  if (timeRemaining <= SKI_YETI_LEAD_TIME && !ski.yeti && ski.yetiState !== 'done') {
    ski.yeti = { x: SKI_COURSE_WIDTH / 2, y: ski.cameraY + SKI_YETI_SPAWN_OFFSET };
    ski.yetiState = 'chasing';
    ski.yetiTarget = null;
    console.log(`[SKI] Yeti spawned!`);
  }

  if (ski.yeti) {
    const aliveNow = Object.values(game.players).filter(
      p => isConnectedRacePlayer(room, p.id) && p.alive && p.wipeoutTimer === 0
    );

    if (ski.yetiState === 'chasing' && aliveNow.length > 0) {
      // Find nearest player
      let nearest = aliveNow[0];
      let nearestDist = Infinity;
      for (const p of aliveNow) {
        const d = Math.sqrt((p.x - ski.yeti.x) ** 2 + (p.y - ski.yeti.y) ** 2);
        if (d < nearestDist) { nearest = p; nearestDist = d; }
      }

      // Move toward nearest
      const dx = nearest.x - ski.yeti.x;
      const dy = nearest.y - ski.yeti.y;
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist > 0) {
        ski.yeti.x += (dx / dist) * SKI_YETI_SPEED;
        ski.yeti.y += (dy / dist) * SKI_YETI_SPEED;
      }

      // Check if yeti reaches a player — knock them over, then flee
      for (const p of aliveNow) {
        const d = Math.sqrt((p.x - ski.yeti.x) ** 2 + (p.y - ski.yeti.y) ** 2);
        if (d < 40) {
          p.wipeoutTimer = SKI_WIPEOUT_TICKS;
          p.vx = 0;
          p.vy = SKI_CAMERA_SPEED;
          p.score = Math.max(0, p.score - SKI_CRASH_PENALTY * 5); // yeti hit = 5x penalty
          ski.yetiState = 'fleeing';
          console.log(`[SKI] Yeti knocked over ${p.name}! (-${SKI_CRASH_PENALTY * 5} pts)`);
          break;
        }
      }
    } else if (ski.yetiState === 'fleeing') {
      // Run off screen to the top
      ski.yeti.y -= SKI_YETI_SPEED * 1.5;
      if (ski.yeti.y < ski.cameraY - 200) {
        // Gone for good
        ski.yeti = null;
        ski.yetiState = 'done';
      }
    }

    // Keep yeti on screen vertically while chasing
    if (ski.yeti && ski.yetiState === 'chasing') {
      if (ski.yeti.y < ski.cameraY) ski.yeti.y = ski.cameraY;
      if (ski.yeti.y > ski.cameraY + CANVAS_HEIGHT) ski.yeti.y = ski.cameraY + CANVAS_HEIGHT;
    }
  }

  // Game over: time's up
  if (timeRemaining <= 0) {
    endSkiGame(room);
    return;
  }

  // Broadcast state
  const visibleObstacles = ski.obstacles.filter(o =>
    o.y > ski.cameraY - 100 && o.y < ski.cameraY + CANVAS_HEIGHT + 200
  );

  const playerStates = {};
  for (const [id, player] of Object.entries(game.players)) {
    if (!isConnectedRacePlayer(room, id)) continue;
    playerStates[id] = {
      id: player.id,
      x: player.x,
      y: player.y,
      vx: player.vx,
      vy: player.vy,
      alive: player.alive,
      distance: player.distance,
      wipeoutTimer: player.wipeoutTimer,
      trickTimer: player.trickTimer,
      score: player.score,
      name: player.name,
      color: player.color,
      spriteUrl: player.spriteUrl,
      aimDx: player.aimDx || 0,
      aimDy: player.aimDy || 0,
    };
  }

  broadcastToRoom(roomId, {
    type: 'game:ski-state',
    players: playerStates,
    obstacles: visibleObstacles.map(o => ({ type: o.type, x: o.x, y: o.y, w: o.w, h: o.h, subtype: o.subtype })),
    snowballs: ski.snowballs.map(sb => ({ x: sb.x, y: sb.y, ownerId: sb.ownerId })),
    yeti: ski.yeti ? { x: ski.yeti.x, y: ski.yeti.y } : null,
    cameraY: ski.cameraY,
    timeRemaining: Math.ceil(timeRemaining / 30), // send as seconds
  });
}

function endSkiGame(room) {
  room.game.phase = 'game_over';

  const standings = Object.values(room.game.players)
    .filter(p => isConnectedRacePlayer(room, p.id))
    .map(p => ({ id: p.id, name: p.name, color: p.color, score: p.score }))
    .sort((a, b) => b.score - a.score); // higher score = better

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
    ws.lastPongAt = Date.now();
    heartbeatInterval = setInterval(() => {
      if (ws.readyState !== ws.OPEN) return;
      if (Date.now() - (ws.lastPongAt || 0) > STALE_CONNECTION_MS) {
        console.log(`[HEARTBEAT] Closing stale socket for ${ws.username || 'unknown user'}`);
        ws.terminate();
        return;
      }
      ws.send(JSON.stringify({ type: 'ping' }));
    }, HEARTBEAT_INTERVAL_MS);
  }

  ws.on('message', (data) => {
    let message;
    try { message = JSON.parse(data.toString()); }
    catch { ws.send(JSON.stringify({ type: 'error', error: 'Invalid JSON' })); return; }

    const { type } = message;

    if (!['pong', 'game:state'].includes(type)) {
      console.log(`[MSG] ${user?.username || '?'}: ${type}`);
    }

    if (type === 'pong') {
      ws.lastPongAt = Date.now();
      return;
    }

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
          pendingDisconnects: new Map(),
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

      cancelPendingDisconnect(room, id);

      ws.playerId = id;
      ws.username = username;
      ws.roomId = roomId;
      ws.role = role;

      const prior = room.participants.get(id);
      if (prior && prior !== ws) {
        try { prior.close(4000, 'Replaced by newer connection'); } catch {}
      }
      room.participants.set(id, ws);

      // If game exists, add player to it (or re-add on reconnect)
      let joinedAsNewRacer = false;
      if (room.game && role !== 'host') {
        const player = addPlayerToExistingGame(room, id, username);
        joinedAsNewRacer = !!player;
      }

      if (room.game && room.game.gameMode === 'ski' && room.game.phase === 'playing') {
        // Mid-game ski join/rejoin: ensure controller switches into active race mode.
        ws.send(JSON.stringify({ type: 'game:ski-start', courseWidth: SKI_COURSE_WIDTH }));
        if (joinedAsNewRacer) {
          console.log(`[SKI] ${username} joined mid-game with 0 points`);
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
        const sdyRaw = Number(message.dy);
        let sdx = Number.isFinite(sdxRaw) ? Math.max(-1, Math.min(1, sdxRaw)) : 0;
        let sdy = Number.isFinite(sdyRaw) ? Math.max(-1, Math.min(1, sdyRaw)) : 0;
        // Normalize so diagonal movement isn't faster than cardinal
        const inputMag = Math.sqrt(sdx * sdx + sdy * sdy);
        if (inputMag > 1) {
          sdx /= inputMag;
          sdy /= inputMag;
        }
        // Set target velocities directly — physics loop will smoothly lerp toward them
        skiPlayer.targetVx = sdx * SKI_MAX_LATERAL_SPEED;
        skiPlayer.targetVy = SKI_CAMERA_SPEED + sdy * SKI_SPEED_VARIANCE;
        break;
      }

      // ── Ski snowball throw ──
      case 'game:ski-snowball': {
        if (!room.game || room.game.gameMode !== 'ski' || room.game.phase !== 'playing') break;
        const sbPlayer = room.game.players[user.id] || room.game.players[`${user.id}-test`];
        if (!sbPlayer || !sbPlayer.alive || sbPlayer.wipeoutTimer > 0) break;
        if (sbPlayer.snowballCooldown > 0) break;

        const sbDxRaw = Number(message.dx);
        const sbDyRaw = Number(message.dy);
        const sbPower = Number(message.power);
        if (!Number.isFinite(sbDxRaw) || !Number.isFinite(sbDyRaw) || !Number.isFinite(sbPower)) break;

        // Normalize direction
        const sbDist = Math.sqrt(sbDxRaw * sbDxRaw + sbDyRaw * sbDyRaw);
        if (sbDist < 0.1) break;
        const sbNx = sbDxRaw / sbDist;
        const sbNy = sbDyRaw / sbDist;

        // Create snowball projectile at player position
        room.game.ski.snowballs.push({
          x: sbPlayer.x,
          y: sbPlayer.y,
          vx: sbNx * SKI_SNOWBALL_SPEED,
          vy: sbNy * SKI_SNOWBALL_SPEED + SKI_CAMERA_SPEED, // inherit camera scroll
          ownerId: sbPlayer.id,
          lifetime: SKI_SNOWBALL_LIFETIME,
        });

        sbPlayer.snowballCooldown = SKI_SNOWBALL_COOLDOWN;
        sbPlayer.aimDx = 0;
        sbPlayer.aimDy = 0;
        break;
      }

      // ── Ski aim direction (live arrow on player) ──
      case 'game:ski-aim': {
        if (!room.game || room.game.gameMode !== 'ski' || room.game.phase !== 'playing') break;
        const aimPlayer = room.game.players[user.id] || room.game.players[`${user.id}-test`];
        if (!aimPlayer) break;
        const aDx = Number(message.dx);
        const aDy = Number(message.dy);
        aimPlayer.aimDx = Number.isFinite(aDx) ? Math.max(-1, Math.min(1, aDx)) : 0;
        aimPlayer.aimDy = Number.isFinite(aDy) ? Math.max(-1, Math.min(1, aDy)) : 0;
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

      // ── Player explicitly leaves ──
      case 'player:leave': {
        if (!user || !room) break;
        // Cancel any pending disconnect timer
        cancelPendingDisconnect(room, user.id);
        // Remove from game immediately
        removePlayerFromGame(room, user.id, 'leave');
        // Remove from participants
        room.participants.delete(user.id);
        // Broadcast to host
        broadcastToRoom(room.id, { type: 'player:left', playerId: user.id, playerName: user.username });
        console.log(`${user.username} left room ${user.roomId} voluntarily`);
        cleanupRoom(user.roomId);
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

    // Ignore stale close events from replaced sockets.
    const currentWs = room.participants.get(user.id);
    if (currentWs && currentWs !== ws) {
      return;
    }

    room.participants.delete(user.id);
    scheduleDisconnectRemoval(room, user);
    console.log(`${user.username} disconnected from room ${user.roomId}; waiting ${DISCONNECT_GRACE_MS}ms before removal`);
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
