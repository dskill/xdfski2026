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

function envInt(name, fallback) {
  const raw = process.env[name];
  if (!raw) return fallback;
  const value = Number.parseInt(raw, 10);
  return Number.isFinite(value) ? value : fallback;
}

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
const SKI_LEVEL_COUNT = Math.max(1, envInt('SKI_LEVEL_COUNT', 3));
const SKI_LEVEL_DURATION_TICKS = Math.max(5 * 30, envInt('SKI_LEVEL_SECONDS', 20) * 30);
const SKI_UPGRADE_PHASE_SECONDS = Math.max(3, envInt('SKI_UPGRADE_SECONDS', 15));
const SKI_TOTAL_DURATION_TICKS = SKI_LEVEL_COUNT * SKI_LEVEL_DURATION_TICKS;
// Player sprite is ~512x512 per frame at SKIER_SCALE 0.26 → ~133x133 on screen
// Use a hitbox slightly smaller than visual for fair gameplay
const SKI_PLAYER_HB_W = 80;         // player hitbox width (bottom-center anchored)
const SKI_PLAYER_HB_H = 100;        // player hitbox height
const CANVAS_HEIGHT = 1080;
const DEFAULT_SPRITE_URL = '/generated/default-sprite.png';

const UPGRADE_RARITY_WEIGHT = {
  common: 1,
  uncommon: 0.8,
  rare: 0.45,
};

const ROGUE_UPGRADES = [
  {
    id: 'edge-control',
    name: 'Edge Control',
    rarity: 'common',
    cost: 500,
    description: 'Sharper turns. +20% lateral control.',
    effects: { lateralPct: 0.2 },
  },
  {
    id: 'powder-thrusters',
    name: 'Powder Thrusters',
    rarity: 'common',
    cost: 700,
    description: 'Carry speed through the downhill. +18% speed variance.',
    effects: { variancePct: 0.18 },
  },
  {
    id: 'quick-pack',
    name: 'Quick Pack',
    rarity: 'common',
    cost: 800,
    description: 'Throw more often. -25% snowball cooldown.',
    effects: { snowballCooldownPct: -0.25 },
  },
  {
    id: 'trick-fever',
    name: 'Trick Fever',
    rarity: 'uncommon',
    cost: 1100,
    description: 'Jumps get juiced. +50% trick points.',
    effects: { trickPointsPct: 0.5 },
  },
  {
    id: 'snack-magnet',
    name: 'Snack Magnet',
    rarity: 'uncommon',
    cost: 1200,
    description: 'Easier food pickups. +30% pickup range.',
    effects: { pickupRadiusPct: 0.3 },
  },
  {
    id: 'impact-foam',
    name: 'Impact Foam',
    rarity: 'uncommon',
    cost: 1300,
    description: 'Less pain on crashes. -35% crash penalty and wipeout time.',
    effects: { crashPenaltyPct: -0.35, wipeoutPct: -0.35 },
  },
  {
    id: 'blizzard-core',
    name: 'Blizzard Core',
    rarity: 'rare',
    cost: 1700,
    description: 'All scoring is stronger. +22% score gain.',
    effects: { scoreGainPct: 0.22 },
  },
  {
    id: 'ice-rails',
    name: 'Ice Rails',
    rarity: 'rare',
    cost: 1900,
    description: 'Unstoppable carving. +35% lateral, +20% speed variance.',
    effects: { lateralPct: 0.35, variancePct: 0.2 },
  },
  {
    id: 'yeti-insurance',
    name: 'Yeti Insurance',
    rarity: 'rare',
    cost: 2100,
    description: 'First Yeti hit is absorbed this race.',
    effects: { yetiShieldCharges: 1 },
  },
];

const UPGRADE_MAP = Object.fromEntries(ROGUE_UPGRADES.map(u => [u.id, u]));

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

const PLAYER_PROGRESS_PATH = join(__dirname, 'data', 'player-progress.json');

async function createPlayerProgressStore() {
  let useJsonFallback = true;
  let pgClient = null;

  async function readFallbackFile() {
    try {
      const raw = await readFile(PLAYER_PROGRESS_PATH, 'utf8');
      return JSON.parse(raw);
    } catch {
      return { players: {} };
    }
  }

  try {
    const databaseUrl = process.env.DATABASE_URL || process.env.POSTGRES_URL || 'postgres://postgres:postgres@127.0.0.1:5432/postgres';
    const pgMod = await import('pg');
    pgClient = new pgMod.Client({ connectionString: databaseUrl });
    await pgClient.connect();
    await pgClient.query(`
      CREATE TABLE IF NOT EXISTS rogue_players (
        name TEXT PRIMARY KEY,
        lifetime_points INTEGER NOT NULL DEFAULT 0,
        runs_played INTEGER NOT NULL DEFAULT 0,
        sprite_url TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);
    await pgClient.query(`ALTER TABLE rogue_players ADD COLUMN IF NOT EXISTS sprite_url TEXT;`);
    await pgClient.query(`
      CREATE TABLE IF NOT EXISTS rogue_player_unlocks (
        player_name TEXT NOT NULL REFERENCES rogue_players(name) ON DELETE CASCADE,
        upgrade_id TEXT NOT NULL,
        unlocked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        PRIMARY KEY (player_name, upgrade_id)
      );
    `);

    // One-time best-effort migration from JSON fallback so existing jam characters appear in Postgres.
    const fallbackData = await readFallbackFile();
    const fallbackPlayers = Object.values(fallbackData.players || {});
    if (fallbackPlayers.length > 0) {
      for (const fallbackPlayer of fallbackPlayers) {
        const name = String(fallbackPlayer.name || '').trim().slice(0, 24);
        if (!name) continue;
        const lifetimePoints = Math.max(0, Number(fallbackPlayer.lifetimePoints) || 0);
        const runsPlayed = Math.max(0, Number(fallbackPlayer.runsPlayed) || 0);
        const spriteUrl = typeof fallbackPlayer.spriteUrl === 'string' ? fallbackPlayer.spriteUrl : null;
        await pgClient.query(
          `INSERT INTO rogue_players (name, lifetime_points, runs_played, sprite_url)
           VALUES ($1, $2, $3, $4)
           ON CONFLICT (name) DO UPDATE
           SET lifetime_points = GREATEST(rogue_players.lifetime_points, EXCLUDED.lifetime_points),
               runs_played = GREATEST(rogue_players.runs_played, EXCLUDED.runs_played),
               sprite_url = COALESCE(rogue_players.sprite_url, EXCLUDED.sprite_url),
               updated_at = NOW()`,
          [name, lifetimePoints, runsPlayed, spriteUrl]
        );

        const unlocks = Array.isArray(fallbackPlayer.unlockedUpgradeIds) ? fallbackPlayer.unlockedUpgradeIds : [];
        for (const upgradeId of unlocks) {
          if (!UPGRADE_MAP[upgradeId]) continue;
          await pgClient.query(
            `INSERT INTO rogue_player_unlocks (player_name, upgrade_id)
             VALUES ($1, $2)
             ON CONFLICT (player_name, upgrade_id) DO NOTHING`,
            [name, upgradeId]
          );
        }
      }
      console.log(`[ROGUE] Migrated ${fallbackPlayers.length} fallback character(s) into Postgres`);
    }

    useJsonFallback = false;
    console.log('[ROGUE] Player progress store connected to Postgres');
  } catch (error) {
    console.warn('[ROGUE] Postgres unavailable, falling back to JSON progress file:', error?.message || error);
  }

  async function readFallback() {
    return readFallbackFile();
  }

  async function writeFallback(data) {
    await mkdir(join(__dirname, 'data'), { recursive: true });
    await writeFile(PLAYER_PROGRESS_PATH, JSON.stringify(data, null, 2), 'utf8');
  }

  async function getOrCreateCharacter(rawName) {
    const name = String(rawName || '').trim().slice(0, 24);
    if (!name) throw new Error('Missing character name');

    if (!useJsonFallback && pgClient) {
      await pgClient.query(
        `INSERT INTO rogue_players (name) VALUES ($1) ON CONFLICT (name) DO NOTHING`,
        [name]
      );
      const profile = await pgClient.query(
        `SELECT name, lifetime_points, runs_played, sprite_url FROM rogue_players WHERE name = $1`,
        [name]
      );
      const unlocks = await pgClient.query(
        `SELECT upgrade_id FROM rogue_player_unlocks WHERE player_name = $1 ORDER BY unlocked_at ASC`,
        [name]
      );
      return {
        name,
        lifetimePoints: profile.rows[0]?.lifetime_points || 0,
        runsPlayed: profile.rows[0]?.runs_played || 0,
        spriteUrl: profile.rows[0]?.sprite_url || null,
        unlockedUpgradeIds: unlocks.rows.map(r => r.upgrade_id),
      };
    }

    const data = await readFallback();
    if (!data.players[name]) {
      data.players[name] = {
        name,
        lifetimePoints: 0,
        runsPlayed: 0,
        spriteUrl: null,
        unlockedUpgradeIds: [],
        updatedAt: Date.now(),
      };
      await writeFallback(data);
    }
    const player = data.players[name];
    return {
      name: player.name,
      lifetimePoints: player.lifetimePoints || 0,
      runsPlayed: player.runsPlayed || 0,
      spriteUrl: player.spriteUrl || null,
      unlockedUpgradeIds: Array.isArray(player.unlockedUpgradeIds) ? player.unlockedUpgradeIds : [],
    };
  }

  async function listCharacters(limit = 40) {
    if (!useJsonFallback && pgClient) {
      const profiles = await pgClient.query(
        `SELECT name, lifetime_points, runs_played, sprite_url
         FROM rogue_players
         ORDER BY updated_at DESC, lifetime_points DESC
         LIMIT $1`,
        [Math.max(1, Math.min(200, limit))]
      );
      const unlockCounts = await pgClient.query(
        `SELECT player_name, COUNT(*)::int AS count
         FROM rogue_player_unlocks
         GROUP BY player_name`
      );
      const countMap = Object.fromEntries(unlockCounts.rows.map(r => [r.player_name, r.count]));
      return profiles.rows.map(row => ({
        name: row.name,
        lifetimePoints: row.lifetime_points,
        runsPlayed: row.runs_played,
        spriteUrl: row.sprite_url || null,
        unlockCount: countMap[row.name] || 0,
      }));
    }

    const data = await readFallback();
    const entries = Object.values(data.players || {})
      .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
      .slice(0, Math.max(1, Math.min(200, limit)));
    return entries.map(player => ({
      name: player.name,
      lifetimePoints: player.lifetimePoints || 0,
      runsPlayed: player.runsPlayed || 0,
      spriteUrl: player.spriteUrl || null,
      unlockCount: Array.isArray(player.unlockedUpgradeIds) ? player.unlockedUpgradeIds.length : 0,
    }));
  }

  async function unlockUpgrade(rawName, upgradeId) {
    const profile = await getOrCreateCharacter(rawName);
    if (!UPGRADE_MAP[upgradeId]) return false;
    if (profile.unlockedUpgradeIds.includes(upgradeId)) return false;

    if (!useJsonFallback && pgClient) {
      await pgClient.query(
        `INSERT INTO rogue_player_unlocks (player_name, upgrade_id) VALUES ($1, $2)
         ON CONFLICT (player_name, upgrade_id) DO NOTHING`,
        [profile.name, upgradeId]
      );
      await pgClient.query(`UPDATE rogue_players SET updated_at = NOW() WHERE name = $1`, [profile.name]);
      return true;
    }

    const data = await readFallback();
    const player = data.players[profile.name] || {
      name: profile.name,
      lifetimePoints: 0,
      runsPlayed: 0,
      spriteUrl: null,
      unlockedUpgradeIds: [],
      updatedAt: Date.now(),
    };
    if (!player.unlockedUpgradeIds.includes(upgradeId)) {
      player.unlockedUpgradeIds.push(upgradeId);
      player.updatedAt = Date.now();
      data.players[profile.name] = player;
      await writeFallback(data);
      return true;
    }
    return false;
  }

  async function recordRun(rawName, points) {
    const profile = await getOrCreateCharacter(rawName);
    const numericPoints = Math.max(0, Math.floor(Number(points) || 0));

    if (!useJsonFallback && pgClient) {
      await pgClient.query(
        `UPDATE rogue_players
         SET lifetime_points = lifetime_points + $2,
             runs_played = runs_played + 1,
             updated_at = NOW()
         WHERE name = $1`,
        [profile.name, numericPoints]
      );
      return;
    }

    const data = await readFallback();
    const player = data.players[profile.name] || {
      name: profile.name,
      lifetimePoints: 0,
      runsPlayed: 0,
      spriteUrl: null,
      unlockedUpgradeIds: [],
      updatedAt: Date.now(),
    };
    player.lifetimePoints = (player.lifetimePoints || 0) + numericPoints;
    player.runsPlayed = (player.runsPlayed || 0) + 1;
    player.updatedAt = Date.now();
    data.players[profile.name] = player;
    await writeFallback(data);
  }

  async function setCharacterSprite(rawName, spriteUrl) {
    const profile = await getOrCreateCharacter(rawName);
    const normalizedSprite = typeof spriteUrl === 'string' && spriteUrl.trim() ? spriteUrl.trim() : null;
    if (!normalizedSprite) return false;

    if (!useJsonFallback && pgClient) {
      await pgClient.query(
        `UPDATE rogue_players SET sprite_url = $2, updated_at = NOW() WHERE name = $1`,
        [profile.name, normalizedSprite]
      );
      return true;
    }

    const data = await readFallback();
    const player = data.players[profile.name] || {
      name: profile.name,
      lifetimePoints: 0,
      runsPlayed: 0,
      spriteUrl: null,
      unlockedUpgradeIds: [],
      updatedAt: Date.now(),
    };
    player.spriteUrl = normalizedSprite;
    player.updatedAt = Date.now();
    data.players[profile.name] = player;
    await writeFallback(data);
    return true;
  }

  async function purchaseUpgrade(rawName, upgradeId) {
    const profile = await getOrCreateCharacter(rawName);
    const def = UPGRADE_MAP[upgradeId];
    if (!def) return { ok: false, reason: 'invalid_upgrade' };
    if (profile.unlockedUpgradeIds.includes(upgradeId)) return { ok: false, reason: 'already_owned' };
    const cost = Math.max(0, Number(def.cost) || 0);
    if ((profile.lifetimePoints || 0) < cost) return { ok: false, reason: 'not_enough_points' };

    if (!useJsonFallback && pgClient) {
      await pgClient.query('BEGIN');
      try {
        const current = await pgClient.query(
          `SELECT lifetime_points FROM rogue_players WHERE name = $1 FOR UPDATE`,
          [profile.name]
        );
        const points = current.rows[0]?.lifetime_points || 0;
        if (points < cost) {
          await pgClient.query('ROLLBACK');
          return { ok: false, reason: 'not_enough_points' };
        }
        await pgClient.query(
          `UPDATE rogue_players
           SET lifetime_points = lifetime_points - $2,
               updated_at = NOW()
           WHERE name = $1`,
          [profile.name, cost]
        );
        await pgClient.query(
          `INSERT INTO rogue_player_unlocks (player_name, upgrade_id)
           VALUES ($1, $2)
           ON CONFLICT (player_name, upgrade_id) DO NOTHING`,
          [profile.name, upgradeId]
        );
        await pgClient.query('COMMIT');
        const updated = await getOrCreateCharacter(profile.name);
        return { ok: true, profile: updated };
      } catch (error) {
        await pgClient.query('ROLLBACK');
        throw error;
      }
    }

    const data = await readFallback();
    const player = data.players[profile.name] || {
      name: profile.name,
      lifetimePoints: 0,
      runsPlayed: 0,
      spriteUrl: null,
      unlockedUpgradeIds: [],
      updatedAt: Date.now(),
    };
    player.unlockedUpgradeIds = Array.isArray(player.unlockedUpgradeIds) ? player.unlockedUpgradeIds : [];
    if (player.unlockedUpgradeIds.includes(upgradeId)) return { ok: false, reason: 'already_owned' };
    if ((player.lifetimePoints || 0) < cost) return { ok: false, reason: 'not_enough_points' };
    player.lifetimePoints -= cost;
    player.unlockedUpgradeIds.push(upgradeId);
    player.updatedAt = Date.now();
    data.players[profile.name] = player;
    await writeFallback(data);
    return { ok: true, profile: await getOrCreateCharacter(profile.name) };
  }

  return {
    getOrCreateCharacter,
    listCharacters,
    unlockUpgrade,
    recordRun,
    setCharacterSprite,
    purchaseUpgrade,
  };
}

const playerProgressStorePromise = createPlayerProgressStore();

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
    req.on('end', async () => {
      try {
        const { username, roomId, role } = JSON.parse(body);
        if (!roomId) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Missing roomId' }));
          return;
        }
        const normalizedName = String(username || 'Player').trim().slice(0, 24) || 'Player';
        if (role !== 'host') {
          const store = await playerProgressStorePromise;
          await store.getOrCreateCharacter(normalizedName);
        }
        const id = randomUUID();
        const token = jwt.sign(
          { username: normalizedName, roomId, id, role: role || 'player' },
          JWT_SECRET,
          { expiresIn: '24h' }
        );
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ token, id, username: normalizedName }));
      } catch (e) {
        console.error('[AUTH] Error:', e);
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Invalid JSON: ' + e.message }));
      }
    });
    return;
  }

  if (url.pathname === '/api/characters' && req.method === 'GET') {
    try {
      const limit = Number(url.searchParams.get('limit') || 40);
      const store = await playerProgressStorePromise;
      const characters = await store.listCharacters(limit);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ characters }));
    } catch (error) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Failed to list characters' }));
    }
    return;
  }

  if (url.pathname === '/api/characters/select' && req.method === 'POST') {
    let body = '';
    req.on('data', chunk => body += chunk);
    req.on('end', async () => {
      try {
        const { name } = JSON.parse(body || '{}');
        const normalized = String(name || '').trim().slice(0, 24);
        if (!normalized) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Missing name' }));
          return;
        }
        const store = await playerProgressStorePromise;
        const profile = await store.getOrCreateCharacter(normalized);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(profile));
      } catch {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Invalid request body' }));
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

function pickCaptainId(room) {
  for (const [pid, pws] of room.participants) {
    if (pws.role !== 'host') return pid;
  }
  return null;
}

function refreshCaptain(room) {
  const nextCaptain = pickCaptainId(room);
  if (room.captainId === nextCaptain) return;
  room.captainId = nextCaptain;
  broadcastToRoom(room.id, { type: 'room:captain', captainId: nextCaptain });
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
    refreshCaptain(latestRoom);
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
    player.levelScore = 0;
    player.roguePickSubmitted = false;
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

function buildShopState(profile) {
  const owned = new Set(profile.unlockedUpgradeIds || []);
  return {
    lifetimePoints: profile.lifetimePoints || 0,
    upgrades: ROGUE_UPGRADES.map(upgrade => {
      const cost = Math.max(0, Number(upgrade.cost) || 0);
      const isOwned = owned.has(upgrade.id);
      return {
        id: upgrade.id,
        name: upgrade.name,
        rarity: upgrade.rarity,
        description: upgrade.description,
        cost,
        owned: isOwned,
        affordable: !isOwned && (profile.lifetimePoints || 0) >= cost,
      };
    }),
  };
}

async function sendShopStateToPlayer(room, player) {
  if (!player || player.id.endsWith('-test')) return;
  const store = await playerProgressStorePromise;
  const profile = await store.getOrCreateCharacter(player.name);
  sendTo(room.id, player.id, {
    type: 'game:shop',
    ...buildShopState(profile),
  });
}

// ─── Game Logic ───

function getDefaultRogueMods() {
  return {
    lateralMultiplier: 1,
    speedVarianceMultiplier: 1,
    snowballCooldownMultiplier: 1,
    trickPointsMultiplier: 1,
    foodPointsMultiplier: 1,
    crashPenaltyMultiplier: 1,
    wipeoutMultiplier: 1,
    pickupRadiusMultiplier: 1,
    scoreGainMultiplier: 1,
    yetiShieldCharges: 0,
  };
}

function recalcPlayerRogueMods(player) {
  const mods = getDefaultRogueMods();
  const owned = Array.isArray(player.persistentUnlocks) ? player.persistentUnlocks : [];

  for (const upgradeId of owned) {
    const count = 1;
    const def = UPGRADE_MAP[upgradeId];
    if (!def) continue;
    const e = def.effects || {};
    if (e.lateralPct) mods.lateralMultiplier += e.lateralPct * count;
    if (e.variancePct) mods.speedVarianceMultiplier += e.variancePct * count;
    if (e.snowballCooldownPct) mods.snowballCooldownMultiplier += e.snowballCooldownPct * count;
    if (e.trickPointsPct) mods.trickPointsMultiplier += e.trickPointsPct * count;
    if (e.foodPointsPct) mods.foodPointsMultiplier += e.foodPointsPct * count;
    if (e.crashPenaltyPct) mods.crashPenaltyMultiplier += e.crashPenaltyPct * count;
    if (e.wipeoutPct) mods.wipeoutMultiplier += e.wipeoutPct * count;
    if (e.pickupRadiusPct) mods.pickupRadiusMultiplier += e.pickupRadiusPct * count;
    if (e.scoreGainPct) mods.scoreGainMultiplier += e.scoreGainPct * count;
    if (e.yetiShieldCharges) mods.yetiShieldCharges += e.yetiShieldCharges * count;
  }

  mods.snowballCooldownMultiplier = Math.max(0.25, mods.snowballCooldownMultiplier);
  mods.crashPenaltyMultiplier = Math.max(0.2, mods.crashPenaltyMultiplier);
  mods.wipeoutMultiplier = Math.max(0.25, mods.wipeoutMultiplier);
  mods.lateralMultiplier = Math.max(0.5, mods.lateralMultiplier);
  mods.speedVarianceMultiplier = Math.max(0.5, mods.speedVarianceMultiplier);
  mods.pickupRadiusMultiplier = Math.max(1, mods.pickupRadiusMultiplier);
  mods.scoreGainMultiplier = Math.max(1, mods.scoreGainMultiplier);
  mods.foodPointsMultiplier = Math.max(1, mods.foodPointsMultiplier);
  mods.trickPointsMultiplier = Math.max(1, mods.trickPointsMultiplier);

  player.rogueMods = mods;
  player.remainingYetiShield = Math.max(player.remainingYetiShield || 0, mods.yetiShieldCharges);
}

function pickWeightedUnique(options, count) {
  const picked = [];
  const pool = [...options];
  while (picked.length < count && pool.length > 0) {
    const total = pool.reduce((sum, item) => sum + (UPGRADE_RARITY_WEIGHT[item.rarity] || 1), 0);
    let roll = Math.random() * total;
    let idx = 0;
    for (let i = 0; i < pool.length; i++) {
      roll -= (UPGRADE_RARITY_WEIGHT[pool[i].rarity] || 1);
      if (roll <= 0) {
        idx = i;
        break;
      }
    }
    picked.push(pool[idx]);
    pool.splice(idx, 1);
  }
  return picked;
}

function buildUpgradeOptionsForPlayer(player) {
  const unlocked = new Set(player.persistentUnlocks || []);
  const score = Math.floor(player.score || 0);
  const eligible = ROGUE_UPGRADES.filter(upgrade => unlocked.has(upgrade.id) || score >= upgrade.unlockScore);
  const fallback = ROGUE_UPGRADES.filter(upgrade => upgrade.unlockScore === 0);
  const sourcePool = eligible.length >= 3 ? eligible : [...eligible, ...fallback];
  const dedup = [];
  const seen = new Set();
  for (const up of sourcePool) {
    if (!seen.has(up.id)) {
      seen.add(up.id);
      dedup.push(up);
    }
  }
  const picked = pickWeightedUnique(dedup, Math.min(3, dedup.length));
  return picked.map(upgrade => ({
    id: upgrade.id,
    name: upgrade.name,
    rarity: upgrade.rarity,
    description: upgrade.description,
    unlockScore: upgrade.unlockScore,
    isUnlocked: unlocked.has(upgrade.id),
  }));
}

function getPlayerUpgradeSummary(player) {
  const stacks = player.runUpgradeStacks || {};
  return Object.entries(stacks)
    .filter(([, count]) => (Number(count) || 0) > 0)
    .map(([upgradeId, count]) => {
      const def = UPGRADE_MAP[upgradeId];
      return {
        id: upgradeId,
        name: def?.name || upgradeId,
        rarity: def?.rarity || 'common',
        stacks: Number(count) || 0,
      };
    })
    .sort((a, b) => b.stacks - a.stacks || a.name.localeCompare(b.name));
}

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
    persistentUnlocks: [],
    runUpgradeStacks: {},
    newlyUnlocked: [],
    rogueMods: getDefaultRogueMods(),
    remainingYetiShield: 0,
    levelScore: 0,
    roguePickSubmitted: false,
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
    levelNumber: 1,
    levelTick: 0,
    inUpgradePhase: false,
    upgrade: null,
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
    player.levelScore = 0;
    player.roguePickSubmitted = false;
    recalcPlayerRogueMods(player);
    if (!player.spriteUrl) {
      player.spriteUrl = DEFAULT_SPRITE_URL;
    }
  });

  room.game.phase = 'playing';

  broadcastToRoom(room.id, {
    type: 'game:ski-start',
    courseWidth: SKI_COURSE_WIDTH,
    levelNumber: 1,
    totalLevels: SKI_LEVEL_COUNT,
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

async function persistUpgradeUnlock(player, upgradeId) {
  try {
    const store = await playerProgressStorePromise;
    const unlocked = await store.unlockUpgrade(player.name, upgradeId);
    if (unlocked && !player.persistentUnlocks.includes(upgradeId)) {
      player.persistentUnlocks.push(upgradeId);
      player.newlyUnlocked.push(upgradeId);
    }
  } catch (error) {
    console.warn('[ROGUE] Failed to persist unlock:', error?.message || error);
  }
}

function applyUpgradeSelection(player, upgradeId) {
  if (!UPGRADE_MAP[upgradeId]) return false;
  player.runUpgradeStacks[upgradeId] = (player.runUpgradeStacks[upgradeId] || 0) + 1;
  recalcPlayerRogueMods(player);
  player.roguePickSubmitted = true;
  return true;
}

function beginUpgradePhase(room) {
  const { game } = room;
  if (!game?.ski) return;

  game.phase = 'upgrade';
  game.ski.inUpgradePhase = true;

  const connectedPlayers = Object.values(game.players).filter(p => isConnectedRacePlayer(room, p.id));
  const offersByPlayer = {};
  const picks = {};

  for (const player of connectedPlayers) {
    const options = buildUpgradeOptionsForPlayer(player);
    offersByPlayer[player.id] = options;
    picks[player.id] = null;
    player.roguePickSubmitted = false;
    sendTo(room.id, player.id, {
      type: 'game:upgrade-options',
      levelNumber: game.ski.levelNumber,
      totalLevels: SKI_LEVEL_COUNT,
      options,
      score: Math.floor(player.score || 0),
      currentUpgrades: getPlayerUpgradeSummary(player),
      secondsLeft: SKI_UPGRADE_PHASE_SECONDS,
    });
  }

  game.ski.upgrade = {
    startedAt: Date.now(),
    deadlineAt: Date.now() + SKI_UPGRADE_PHASE_SECONDS * 1000,
    offersByPlayer,
    picks,
  };

  broadcastToRoom(room.id, {
    type: 'game:upgrade-phase',
    levelNumber: game.ski.levelNumber,
    totalLevels: SKI_LEVEL_COUNT,
    secondsLeft: SKI_UPGRADE_PHASE_SECONDS,
    picked: [],
    pending: connectedPlayers.map(p => ({ id: p.id, name: p.name })),
  });
}

function publishUpgradeStatus(room) {
  const upgradeState = room.game?.ski?.upgrade;
  if (!upgradeState) return;
  const connectedPlayers = Object.values(room.game.players).filter(p => isConnectedRacePlayer(room, p.id));
  const picked = [];
  const pending = [];
  const secondsLeft = Math.max(0, Math.ceil((upgradeState.deadlineAt - Date.now()) / 1000));
  for (const player of connectedPlayers) {
    const pick = upgradeState.picks[player.id];
    if (pick) {
      picked.push({ id: player.id, name: player.name, upgradeId: pick.id, upgradeName: pick.name });
    } else {
      pending.push({ id: player.id, name: player.name });
      const options = upgradeState.offersByPlayer[player.id] || [];
      // Re-send options while pending so a missed packet doesn't soft-lock the draft UI.
      sendTo(room.id, player.id, {
        type: 'game:upgrade-options',
        levelNumber: room.game.ski.levelNumber,
        totalLevels: SKI_LEVEL_COUNT,
        options,
        score: Math.floor(player.score || 0),
        currentUpgrades: getPlayerUpgradeSummary(player),
        secondsLeft,
      });
    }
  }
  broadcastToRoom(room.id, {
    type: 'game:upgrade-phase',
    levelNumber: room.game.ski.levelNumber,
    totalLevels: SKI_LEVEL_COUNT,
    secondsLeft,
    picked,
    pending,
  });
}

function advanceToNextSkiLevel(room) {
  const { game } = room;
  if (!game?.ski) return;
  game.ski.levelNumber += 1;
  game.ski.levelTick = 0;
  game.ski.inUpgradePhase = false;
  game.ski.upgrade = null;
  game.phase = 'playing';

  broadcastToRoom(room.id, {
    type: 'game:ski-level-start',
    levelNumber: game.ski.levelNumber,
    totalLevels: SKI_LEVEL_COUNT,
  });
}

function finalizeUpgradePhase(room) {
  const { game } = room;
  const upgradeState = game?.ski?.upgrade;
  if (!upgradeState) return;

  const connectedPlayers = Object.values(game.players).filter(p => isConnectedRacePlayer(room, p.id));
  for (const player of connectedPlayers) {
    const existingPick = upgradeState.picks[player.id];
    if (existingPick) continue;
    const options = upgradeState.offersByPlayer[player.id] || [];
    if (options.length === 0) continue;
    const autoPick = options[Math.floor(Math.random() * options.length)];
    applyUpgradeSelection(player, autoPick.id);
    upgradeState.picks[player.id] = {
      id: autoPick.id,
      name: autoPick.name,
      auto: true,
    };
    if (!autoPick.isUnlocked) {
      persistUpgradeUnlock(player, autoPick.id);
    }
    sendTo(room.id, player.id, {
      type: 'game:upgrade-picked',
      upgradeId: autoPick.id,
      upgradeName: autoPick.name,
      currentUpgrades: getPlayerUpgradeSummary(player),
      auto: true,
    });
  }

  publishUpgradeStatus(room);
  advanceToNextSkiLevel(room);
}

function upgradeTick(roomId) {
  const room = rooms.get(roomId);
  if (!room || !room.game || room.game.phase !== 'upgrade' || !room.game.ski?.upgrade) return;

  const upgradeState = room.game.ski.upgrade;
  const connectedPlayers = Object.values(room.game.players).filter(p => isConnectedRacePlayer(room, p.id));
  const allPicked = connectedPlayers.every(player => !!upgradeState.picks[player.id]);
  const expired = Date.now() >= upgradeState.deadlineAt;

  if (allPicked || expired) {
    finalizeUpgradePhase(room);
    return;
  }

  if (!upgradeState.lastStatusTick || Date.now() - upgradeState.lastStatusTick >= 1000) {
    upgradeState.lastStatusTick = Date.now();
    publishUpgradeStatus(room);
  }
}

function skiTick(roomId) {
  const room = rooms.get(roomId);
  if (!room || !room.game) return;
  if (room.game.phase === 'upgrade') {
    upgradeTick(roomId);
    return;
  }
  if (room.game.phase !== 'playing') return;
  const { game } = room;
  const ski = game.ski;
  if (!ski) return;

  // Tick counter and time remaining
  ski.tickCount++;
  ski.levelTick++;
  const timeRemaining = Math.max(0, SKI_TOTAL_DURATION_TICKS - ski.tickCount);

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
      const pickupScale = obs.type === 'food' ? (player.rogueMods?.pickupRadiusMultiplier || 1) : 1;
      const obsW = obs.w * pickupScale;
      const obsH = obs.h * pickupScale;
      const ox = obs.x - obsW / 2, oy = obs.y - obsH / 2;

      if (px < ox + obsW && px + pw > ox && py < oy + obsH && py + ph > oy) {
        if (obs.type === 'jump') {
          if (player.trickTimer <= 0) {
            player.trickTimer = SKI_TRICK_TICKS;
            const trickGain = Math.round(
              SKI_TRICK_POINTS
              * (player.rogueMods?.trickPointsMultiplier || 1)
              * (player.rogueMods?.scoreGainMultiplier || 1)
            );
            player.score += trickGain;
            player.levelScore += trickGain;
          }
        } else if (obs.type === 'food') {
          // Food: collect for points (no wipeout)
          const foodGain = Math.round(
            SKI_FOOD_POINTS
            * (player.rogueMods?.foodPointsMultiplier || 1)
            * (player.rogueMods?.scoreGainMultiplier || 1)
          );
          player.score += foodGain;
          player.levelScore += foodGain;
        } else {
          // Tree or rock: wipeout + point penalty
          player.wipeoutTimer = Math.max(8, Math.round(SKI_WIPEOUT_TICKS * (player.rogueMods?.wipeoutMultiplier || 1)));
          player.vx = 0;
          player.vy = SKI_CAMERA_SPEED;
          const crashPenalty = Math.round(SKI_CRASH_PENALTY * (player.rogueMods?.crashPenaltyMultiplier || 1));
          player.score = Math.max(0, player.score - crashPenalty);
          player.levelScore = Math.max(0, player.levelScore - crashPenalty);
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
        player.wipeoutTimer = Math.max(8, Math.round(SKI_WIPEOUT_TICKS * (player.rogueMods?.wipeoutMultiplier || 1)));
        player.vx = 0;
        player.vy = SKI_CAMERA_SPEED;
        const victimPenalty = Math.round(SKI_CRASH_PENALTY * (player.rogueMods?.crashPenaltyMultiplier || 1));
        player.score = Math.max(0, player.score - victimPenalty);
        player.levelScore = Math.max(0, player.levelScore - victimPenalty);

        const thrower = game.players[sb.ownerId];
        if (thrower) {
          const hitGain = Math.round(
            SKI_SNOWBALL_HIT_POINTS * (thrower.rogueMods?.scoreGainMultiplier || 1)
          );
          thrower.score += hitGain;
          thrower.levelScore += hitGain;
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
          if ((p.remainingYetiShield || 0) > 0) {
            p.remainingYetiShield -= 1;
            console.log(`[SKI] ${p.name} consumed Yeti shield`);
          } else {
            p.wipeoutTimer = Math.max(8, Math.round(SKI_WIPEOUT_TICKS * (p.rogueMods?.wipeoutMultiplier || 1)));
            p.vx = 0;
            p.vy = SKI_CAMERA_SPEED;
            const yetiPenalty = Math.round(SKI_CRASH_PENALTY * 5 * (p.rogueMods?.crashPenaltyMultiplier || 1));
            p.score = Math.max(0, p.score - yetiPenalty); // yeti hit = 5x penalty
            p.levelScore = Math.max(0, p.levelScore - yetiPenalty);
            console.log(`[SKI] Yeti knocked over ${p.name}! (-${yetiPenalty} pts)`);
          }
          ski.yetiState = 'fleeing';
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

  if (ski.levelTick >= SKI_LEVEL_DURATION_TICKS && ski.levelNumber < SKI_LEVEL_COUNT) {
    ski.levelNumber += 1;
    ski.levelTick = 0;
    broadcastToRoom(room.id, {
      type: 'game:ski-level-start',
      levelNumber: ski.levelNumber,
      totalLevels: SKI_LEVEL_COUNT,
    });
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
      runUpgrades: getPlayerUpgradeSummary(player),
    };
  }

  broadcastToRoom(roomId, {
    type: 'game:ski-state',
    players: playerStates,
    obstacles: visibleObstacles.map(o => ({ type: o.type, x: o.x, y: o.y, w: o.w, h: o.h, subtype: o.subtype })),
    snowballs: ski.snowballs.map(sb => ({ x: sb.x, y: sb.y, ownerId: sb.ownerId })),
    yeti: ski.yeti ? { x: ski.yeti.x, y: ski.yeti.y } : null,
    cameraY: ski.cameraY,
    levelNumber: ski.levelNumber,
    totalLevels: SKI_LEVEL_COUNT,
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

  playerProgressStorePromise
    .then(async store => {
      for (const player of Object.values(room.game.players)) {
        if (player.id.endsWith('-test')) continue;
        await store.recordRun(player.name, player.score || 0);
        await sendShopStateToPlayer(room, player);
      }
    })
    .catch(error => {
      console.warn('[ROGUE] Failed to persist run points:', error?.message || error);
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

  ws.on('message', async (data) => {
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
          captainId: null,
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
      refreshCaptain(room);

      // If game exists, add player to it (or re-add on reconnect)
      let joinedAsNewRacer = false;
      let joinedPlayerRef = null;
      if (room.game && role !== 'host') {
        const player = addPlayerToExistingGame(room, id, username);
        joinedAsNewRacer = !!player;
        joinedPlayerRef = player;
      }

      if (joinedPlayerRef && room.game?.gameMode === 'ski') {
        try {
          const store = await playerProgressStorePromise;
          const profile = await store.getOrCreateCharacter(joinedPlayerRef.name);
          joinedPlayerRef.persistentUnlocks = profile.unlockedUpgradeIds || [];
          recalcPlayerRogueMods(joinedPlayerRef);
        } catch (error) {
          console.warn('[ROGUE] Failed to load profile for join:', error?.message || error);
        }
      }

      if (room.game && room.game.gameMode === 'ski' && room.game.phase === 'playing') {
        // Mid-game ski join/rejoin: ensure controller switches into active race mode.
        ws.send(JSON.stringify({
          type: 'game:ski-start',
          courseWidth: SKI_COURSE_WIDTH,
          levelNumber: room.game.ski?.levelNumber || 1,
          totalLevels: SKI_LEVEL_COUNT,
        }));
        if (joinedAsNewRacer) {
          console.log(`[SKI] ${username} joined mid-game with 0 points`);
        }
      }
      if (room.game && room.game.gameMode === 'ski' && room.game.phase === 'upgrade' && role !== 'host') {
        const player = room.game.players[id];
        const upgradeState = room.game.ski?.upgrade;
        if (player && upgradeState) {
          if (!upgradeState.offersByPlayer[id]) {
            upgradeState.offersByPlayer[id] = buildUpgradeOptionsForPlayer(player);
            upgradeState.picks[id] = null;
          }
          ws.send(JSON.stringify({
            type: 'game:upgrade-options',
            levelNumber: room.game.ski.levelNumber,
            totalLevels: SKI_LEVEL_COUNT,
            options: upgradeState.offersByPlayer[id],
            score: Math.floor(player.score || 0),
            secondsLeft: Math.max(0, Math.ceil((upgradeState.deadlineAt - Date.now()) / 1000)),
          }));
          publishUpgradeStatus(room);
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
        captainId: room.captainId || null,
        canControlGame: role === 'host' || id === room.captainId,
        gamePhase: room.game?.phase || 'lobby',
      }));

      if (role !== 'host' && room.game?.gameMode === 'ski' && room.game?.phase === 'game_over') {
        const player = room.game.players[id];
        if (player) {
          sendShopStateToPlayer(room, player).catch(error => {
            console.warn('[ROGUE] Failed to send shop on join:', error?.message || error);
          });
        }
      }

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
        const canControlGame = user.role === 'host' || user.id === room.captainId;
        if (!canControlGame) {
          ws.send(JSON.stringify({ type: 'error', error: 'Only host or lead player can start' }));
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
          const store = await playerProgressStorePromise;
          for (const player of Object.values(room.game.players)) {
            if (player.id.endsWith('-test')) continue;
            const profile = await store.getOrCreateCharacter(player.name);
            player.persistentUnlocks = profile.unlockedUpgradeIds || [];
            recalcPlayerRogueMods(player);
          }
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
        const lateralMax = SKI_MAX_LATERAL_SPEED * (skiPlayer.rogueMods?.lateralMultiplier || 1);
        const speedVariance = SKI_SPEED_VARIANCE * (skiPlayer.rogueMods?.speedVarianceMultiplier || 1);
        skiPlayer.targetVx = sdx * lateralMax;
        skiPlayer.targetVy = SKI_CAMERA_SPEED + sdy * speedVariance;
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

        const cooldown = Math.round(SKI_SNOWBALL_COOLDOWN * (sbPlayer.rogueMods?.snowballCooldownMultiplier || 1));
        sbPlayer.snowballCooldown = Math.max(8, cooldown);
        sbPlayer.aimDx = 0;
        sbPlayer.aimDy = 0;
        break;
      }

      case 'game:upgrade-pick': {
        if (!room.game || room.game.gameMode !== 'ski' || room.game.phase !== 'upgrade') break;
        const upgradeState = room.game.ski?.upgrade;
        if (!upgradeState) break;
        const player = room.game.players[user.id] || room.game.players[`${user.id}-test`];
        if (!player) break;
        if (upgradeState.picks[player.id]) break;

        const pickedId = String(message.upgradeId || '').trim();
        const options = upgradeState.offersByPlayer[player.id] || [];
        const selected = options.find(opt => opt.id === pickedId);
        if (!selected) {
          ws.send(JSON.stringify({ type: 'error', error: 'Invalid upgrade selection' }));
          break;
        }

        const applied = applyUpgradeSelection(player, selected.id);
        if (!applied) break;
        upgradeState.picks[player.id] = { id: selected.id, name: selected.name, auto: false };
        if (!selected.isUnlocked) {
          persistUpgradeUnlock(player, selected.id);
        }

        ws.send(JSON.stringify({
          type: 'game:upgrade-picked',
          upgradeId: selected.id,
          upgradeName: selected.name,
          currentUpgrades: getPlayerUpgradeSummary(player),
          auto: false,
        }));
        publishUpgradeStatus(room);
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
        const canControlGame = user.role === 'host' || user.id === room.captainId;
        if (!canControlGame) break;
        if (room.game) {
          if (room.gameInterval) clearInterval(room.gameInterval);
          room.game = null;
        }
        broadcastToRoom(room.id, { type: 'game:lobby' });
        break;
      }

      case 'game:shop-buy': {
        if (!room.game || room.game.gameMode !== 'ski' || room.game.phase !== 'game_over') break;
        const player = room.game.players[user.id] || room.game.players[`${user.id}-test`];
        if (!player || player.id.endsWith('-test')) break;
        const upgradeId = String(message.upgradeId || '').trim();
        if (!upgradeId) break;
        try {
          const store = await playerProgressStorePromise;
          const result = await store.purchaseUpgrade(player.name, upgradeId);
          if (!result.ok) {
            ws.send(JSON.stringify({ type: 'error', error: `Upgrade purchase failed: ${result.reason}` }));
            await sendShopStateToPlayer(room, player);
            break;
          }
          player.persistentUnlocks = result.profile.unlockedUpgradeIds || [];
          recalcPlayerRogueMods(player);
          await sendShopStateToPlayer(room, player);
        } catch (error) {
          ws.send(JSON.stringify({ type: 'error', error: 'Upgrade purchase failed' }));
          console.warn('[ROGUE] Failed purchase:', error?.message || error);
        }
        break;
      }

      // ── Sprite ready notification ──
      case 'player:sprite': {
        const spriteUrl = typeof message.spriteUrl === 'string' ? message.spriteUrl : '';
        if (!spriteUrl) break;
        // Store at room level so it persists even if game hasn't started
        room.spriteUrls = room.spriteUrls || {};
        room.spriteUrls[user.id] = spriteUrl;
        // Also store on active game player if game is running
        if (room.game && room.game.players[user.id]) {
          room.game.players[user.id].spriteUrl = spriteUrl;
        }
        try {
          const store = await playerProgressStorePromise;
          await store.setCharacterSprite(user.username, spriteUrl);
        } catch (error) {
          console.warn('[ROGUE] Failed to persist character sprite:', error?.message || error);
        }
        broadcastToRoom(room.id, {
          type: 'player:sprite',
          playerId: user.id,
          spriteUrl,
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
        refreshCaptain(room);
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
    refreshCaptain(room);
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
