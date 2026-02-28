# XDF SKI TRIP 2026 -- Game Design & Architecture

Multiplayer desert-golf party game built in a 24-hour game jam. One screen (TV/laptop) shows the course; players aim and shoot from their phones. 9 holes, lowest total strokes wins.

---

## Overview

Think *Desert Golfing* meets Jackbox. A host opens the game on a TV/projector, players join by scanning a QR code on their phones. Each round generates a random polygonal terrain course. Players drag-to-aim on their phone (slingshot mechanic) and the ball physics play out on the shared screen. First player to sink their ball triggers a 10-second countdown for everyone else. After 9 holes, final standings are shown.

Optional twist: players can take a selfie on join and the server uses Gemini to generate a pixel-art character sprite from the photo.

---

## Architecture

```
Phone (Controller)          Server (Node.js)           TV (Host Display)
 +-----------------+        +----------------+        +------------------+
 | JoinPage        |  HTTP  |                |  HTTP  | HostPage         |
 |   name + selfie |------->| /api/auth      |<-------| create-room      |
 |                 |        | /api/create-rm |        |                  |
 | ControllerPage  |  WS    | /api/gen-sprite|  WS    | GameCanvas       |
 |   slingshot UI  |<------>| WebSocket hub  |<------>| canvasRenderer   |
 |   shot input    |        | physics loop   |        | overlays         |
 +-----------------+        +----------------+        +------------------+
```

**Server-authoritative:** All physics run on the server at 30 Hz. Clients never simulate locally. The phone sends `{dx, dy, power}`, the server applies it, ticks the simulation, and broadcasts state. The host display just renders whatever the server tells it.

**Roles:**
- **Host** (`role: 'host'`) -- creates the room, displays on TV, starts game. Not a player.
- **Player** (`role: 'player'`) -- joins from phone, controls their ball via slingshot drag.

---

## Tech Stack

| Layer | Tech |
|-------|------|
| Frontend | React 19 + TypeScript + Vite 6 |
| Styling | Tailwind CSS 3 |
| Rendering | HTML5 Canvas (2D), `requestAnimationFrame` loop |
| Server | Node.js (vanilla `http` + `ws` library) |
| Auth | JWT (jsonwebtoken), no database |
| QR codes | QRious |
| Sprite gen | Google Gemini API (`gemini-3.1-flash-image-preview`) |
| Build | Vite builds to `dist/`, server serves static from `dist/` then `public/` |

No frameworks on the server side -- no Express, no Socket.IO. Just raw `http.createServer` + `ws.WebSocketServer`.

---

## File Structure

```
xdfski2026/
  server.js                          # Single-file server: HTTP, WS, physics, game logic
  package.json
  .env                               # GEMINI_API_KEY (optional, for sprite gen)
  public/                            # Static assets (served as fallback after dist/)
    generated/                       # AI-generated sprite PNGs saved here at runtime
  dist/                              # Vite build output (served first)
  src/
    main.tsx                         # React entry point
    App.tsx                          # Hash-based router (home / host / join / play)
    app.css                          # Global styles
    core/
      types.ts                       # TypeScript interfaces: Player, Ball, Level, GameState, WS messages
      constants.ts                   # Shared tuning: physics, canvas size, colors, timings
    engine/
      terrain.ts                     # Seeded terrain generation (mulberry32 PRNG, polygon interpolation)
      physics.ts                     # Ball physics step (gravity, bounce, friction, hole detection)
    network/
      useWebSocket.ts                # React hook: connect, send, addHandler, auto-reconnect
    rendering/
      canvasRenderer.ts              # Main render function: sky, terrain, hole, players, HUD
      spriteRenderer.ts              # Sprite sheet loader, frame picker, draw with flip
      camera.ts                      # No-op camera (whole level fits on screen)
    sprites/
      api.ts                         # Client-side fetch to /api/generate-sprite
    pages/
      HostPage.tsx                   # TV display: creates room, manages game state, renders overlays
      JoinPage.tsx                   # Phone: enter room code + name, optional selfie capture
      ControllerPage.tsx             # Phone: slingshot input, shot count, status display
    components/
      host/
        GameCanvas.tsx               # <canvas> wrapper, requestAnimationFrame loop
        LobbyOverlay.tsx             # Pre-game: QR code, room code, player list, start button
        CountdownOverlay.tsx         # "X seconds remaining" after first sink
        ResultsOverlay.tsx           # Per-hole score summary
        ScoreboardOverlay.tsx        # Final standings after hole 9
        JoinQRBadge.tsx              # Small persistent QR in bottom-right during gameplay
      controller/
        SlingshotInput.tsx           # Touch/mouse drag-to-aim with power bar
        SelfieCapture.tsx            # Camera capture, crop to 512x512, JPEG data URL
```

---

## Game Flow State Machine

```
                 host sends
                 game:start
  LOBBY ─────────────────────> PLAYING
    ^                            |
    |                            | first player sinks
    |                            v
    |                        COUNTDOWN (10s)
    |                            |
    |                            | all sunk or timer expires
    |                            v
    |                         RESULTS (3s)
    |                            |
    |          +-----------------+----------------+
    |          |                                  |
    |          v (hole < 9)                       v (hole == 9)
    |       PLAYING (next hole)              GAME_OVER
    |                                             |
    +---------------------------------------------+
              host sends game:restart
```

Phases as `GamePhase` type: `'lobby' | 'playing' | 'countdown' | 'results' | 'game_over'`

- **lobby** -- Waiting for players to join. Host screen shows QR + room code.
- **playing** -- Active play. All players can shoot when their ball is at rest.
- **countdown** -- First player sank; 10-second timer for everyone else.
- **results** -- 3-second pause showing per-hole scores. Players who didn't finish get +5 penalty strokes.
- **game_over** -- Final scoreboard. Host can restart to return to lobby.

---

## WebSocket Protocol

### Connection Flow

1. Client `POST /api/auth` with `{username, roomId, role}` --> gets JWT `token` + `id`
2. Client opens WebSocket to `ws(s)://host`
3. Client sends `{type: 'join', token}` over WS
4. Server verifies JWT, adds to room, responds with `joined` message

### Client --> Server Messages

| type | payload | description |
|------|---------|-------------|
| `join` | `{token}` | Authenticate and join room |
| `game:start` | -- | Host starts the game (host-only) |
| `game:input` | `{dx, dy, power}` | Player shot. Direction vector + power (0-20). Server normalizes direction and clamps power. |
| `game:restart` | -- | Host returns to lobby after game over (host-only) |
| `player:sprite` | `{spriteUrl}` | Player's AI-generated sprite is ready |
| `pong` | -- | Heartbeat response |

### Server --> Client Messages

| type | payload | description |
|------|---------|-------------|
| `joined` | `{playerId, roomId, role, players[], gamePhase}` | Confirmation after join. Includes current player list and game phase for mid-game joiners. |
| `player:joined` | `{player: {id, name, role}}` | Broadcast: new player entered the room |
| `player:left` | `{playerId, playerName}` | Broadcast: player disconnected |
| `player:sprite` | `{playerId, spriteUrl}` | Broadcast: player's sprite is available |
| `game:level` | `{level: {seed, terrain[], terrainStep, teeX, teeY, holeX, holeY, width}, holeNumber, totalHoles}` | New hole starting. Terrain is downsampled (every 4th pixel) for bandwidth. Client reconstructs via linear interpolation. |
| `game:state` | `{phase, players: {[id]: PlayerState}, countdown, holeNumber}` | Tick update at 30 Hz during playing/countdown phases. Contains all ball positions + velocities. |
| `game:sunk` | `{playerId, playerName, strokes}` | A player sank their ball |
| `game:results` | `{holeNumber, scores: {[id]: {name, strokes, total}}}` | Hole finished, per-player scores |
| `game:over` | `{standings: [{id, name, color, total, scores[]}]}` | Game complete, sorted by total strokes |
| `game:lobby` | -- | Host restarted, return to lobby |
| `ping` | -- | Server heartbeat (every 30s) |
| `error` | `{error: string}` | Error message |

---

## Terrain Generation

Uses the `mulberry32` seeded PRNG so server and client can generate identical terrain from the same seed (though currently the server generates and sends downsampled heights).

Algorithm:
1. Pick 6-12 random polygon vertices spread across the 1920px width
2. First vertex Y is constrained to middle range (40%-70% of screen) for a playable tee area
3. Last vertex Y is similarly constrained for the hole area
4. Interior vertices have full Y range (40%-85% of canvas height)
5. Sort vertices by X, linearly interpolate between them for angular/jagged terrain
6. Flatten a 60px zone around the tee (x=120) and hole (x=1800)
7. Cut a small parabolic cup at the hole position (depth=5px, width=HOLE_RADIUS*2)

The result is a height map: `number[1920]` where each index is an X pixel and the value is the terrain surface Y.

Over the wire, heights are downsampled 4x (480 values) and the client reconstructs via `reconstructTerrain()` linear interpolation.

---

## Physics Parameters

All physics run server-side at 30 Hz in `gameTick()`.

| Parameter | Value | Notes |
|-----------|-------|-------|
| `GRAVITY` | 0.3 (server) / 0.4 (client constants) | Per-tick downward acceleration. Note: server.js has 0.3, constants.ts has 0.4 -- server wins since it's authoritative. |
| `BOUNCE_DAMPING` | 0.45 | Velocity multiplier on bounce |
| `FRICTION` | 0.98 | Horizontal velocity multiplier when touching terrain |
| `REST_THRESHOLD` | 0.5 | Speed below which ball stops |
| `MAX_POWER` | 20 | Max shot velocity magnitude |
| `BALL_RADIUS` | 8px | Collision radius |
| `HOLE_RADIUS` | 16px | Sink detection radius (ball must also be moving < speed 10) |

Physics step per tick:
1. Apply gravity to vy
2. Move ball by velocity
3. Bounce off left/right edges and top
4. Terrain collision: reflect velocity against surface normal, apply bounce damping + friction
5. If speed < REST_THRESHOLD, stop the ball
6. Kill tiny velocities (vx < 0.05, vy < 0.1 when grounded)
7. Hole detection: if distance to hole < HOLE_RADIUS and speed < 10, ball is sunk

---

## Sprite Generation Pipeline

Optional feature powered by Google Gemini image generation.

1. **Selfie capture** (JoinPage > SelfieCapture component): Opens front camera, captures 512x512 JPEG
2. **Stored in sessionStorage** as data URL, carried to ControllerPage
3. **Upload to server** via `POST /api/generate-sprite` with `{selfieDataUrl, playerId}`
4. **Server calls Gemini** (`gemini-3.1-flash-image-preview`) with the selfie + a prompt requesting a 192x64 pixel art sprite sheet (3 frames: idle, backswing, follow-through)
5. **Server saves PNG** to `public/generated/{playerId}-sprite.png`
6. **Returns URL** `/generated/{playerId}-sprite.png` to client
7. **Client sends `player:sprite`** WS message to broadcast the URL to all participants
8. **Renderer** loads the sprite sheet, picks frame based on ball state (idle=0, moving=alternates 1/2), supports horizontal flip

Sprite frames:
- Frame 0: Idle/standing
- Frame 1: Backswing pose
- Frame 2: Follow-through pose

If no sprite exists, a fallback colored stick figure is drawn (head circle + body rectangle + dot eyes).

---

## Routing

Hash-based routing in `App.tsx`:

| Hash | Route | Component | Device |
|------|-------|-----------|--------|
| `#/` or empty | home | Landing page | Any |
| `#/host` | host | HostPage | TV/laptop |
| `#/join` | join | JoinPage (empty code) | Phone |
| `#/join/ABCD` | join | JoinPage (pre-filled code) | Phone (via QR) |
| `#/play/ABCD` | controller | ControllerPage | Phone (after join) |

---

## How to Run / Develop

```bash
# Install dependencies
npm install

# Create .env (optional, for sprite generation)
echo "GEMINI_API_KEY=your-key-here" > .env

# Development mode (Vite watch + nodemon)
npm run dev

# Production
npm run build
npm start
```

Server runs on port 8000. Open `http://localhost:8000/#/host` on the TV, scan the QR code from phones to join.

Room codes are 4 random uppercase letters (excluding I, O to avoid confusion).

---

## Known Issues / TODOs

- **Physics constant mismatch:** `GRAVITY` is 0.3 in `server.js` but 0.4 in `src/core/constants.ts`. The server value is what matters (server-authoritative), but the client constants file is misleading. The client physics engine (`src/engine/physics.ts`) exists but is unused -- only the server runs physics.

- **Camera is a no-op:** The camera module exists but does nothing. The entire 1920x1080 level fits on screen. If levels ever get wider, camera would need to be implemented.

- **No client-side prediction:** Balls update only when server state arrives (30 Hz). Could feel laggy on bad connections. No interpolation or extrapolation.

- **Mid-game join scoring:** Players who join mid-game get score 0 for missed holes, which actually benefits them on the leaderboard. Should probably assign par or average score instead.

- **No persistent state:** Everything is in-memory. Server restart = all rooms gone. No database.

- **Sprite generation reliability:** Depends on Gemini API availability and output format. The prompt asks for transparent background but there's no guarantee. Sprite sheets with unexpected dimensions would render incorrectly.

- **Rate limiting is IP-based:** 30 connections per 60 seconds per IP. Could be too restrictive if many players share a network (e.g., same WiFi at a party).

- **`dev` script:** Uses `&` to run Vite watch and nodemon in parallel, which makes the combined output messy and SIGTERM handling unreliable.

- **No sound:** The game has no audio at all.

- **Terrain can generate unfair layouts:** The random polygon approach can create nearly vertical walls or deep valleys that make a hole nearly impossible. No validation that the course is actually completable.

- **Handler map is 1:1:** `useWebSocket` stores one handler per message type. If two components both want to listen to the same type, the second registration silently replaces the first.
