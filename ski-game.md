# Ski Mode — Architecture & Design Reference

## Game Rules

**Concept:** SkiFree-inspired multiplayer downhill skiing party game. Host displays on TV, players join from phones via QR code. 1-minute timed rounds, highest score wins.

**Controls:** Twin-stick gamepad layout on phone. Left stick = movement (analog pad), right stick = aim/throw snowballs (auto-fires on cooldown while held). Server lerps player velocity toward target (SKI_LERP=0.7, near-instant). Input vectors are normalized so diagonal movement equals cardinal speed. Constant camera scroll at SKI_CAMERA_SPEED=18, players clamped to screen bounds.

**Scoring:** Points-based, 1-minute game duration.
- +100 pts for hitting jumps (trick animation)
- +150 pts for collecting food pickups (lasagna, enchilada, sushi)
- +75 pts for hitting another player with a snowball (thrower)
- -50 pts for crashing into trees/rocks (wipeout)
- -50 pts for being hit by a snowball (victim)
- -250 pts for being hit by the yeti (5x crash penalty)
- No passive distance points
- Floating +/- score popups appear above player on score changes

**Obstacles:** Generated in bands (SKI_OBSTACLE_BAND=400):
- Trees (25%): 90x90 hitbox, wipeout on collision. Generated sprite (tree-sprite.png), render size 90.
- Rocks (15%): 25x25 hitbox, wipeout on collision. Generated sprite (rock-sprite.png), render size 90.
- Food (15%): 50x50 hitbox, +150 pts on collect, no wipeout. 3 subtypes: lasagna, enchilada, sushi. Generated sprites, render size 110.
- Jumps (45%): 140x140 hitbox, triggers trick animation + points. Generated sprite (jump-sprite.png), render size 240.

**Snowball System:** Twin-stick auto-fire. Players hold a direction on the right stick and snowballs fire automatically every 2s (SKI_SNOWBALL_COOLDOWN=60 ticks). Constant power, only direction matters. Snowball speed=40, lifetime=90 ticks (3s), collision radius=15. Aim arrow renders on player character while aiming. Server enforces cooldown.

**Wipeout:** 25 ticks (~0.8s). Player shakes side-to-side + drifts up visually. Cannot steer. Inputs stay visible during wipeout (don't hide twin sticks).

**Yeti:** Spawns once 15s before game end. Chases nearest player at speed 30. On contact: wipeout + 5x penalty (-250 pts). Then flees permanently (yetiState: idle → chasing → fleeing → done).

**Mid-game join:** Players can join during a running game. Initialized with score=0, placed at camera center. Client correctly sets status to 'playing' via gamePhase field on join message.

**Leave/rejoin:** LEAVE button on controller sends player back to join page to re-enter with a new character.

---

## Architecture

```
Phone (Controller)          Server (Node.js)           TV (Host Display)
 +-----------------+        +----------------+        +------------------+
 | JoinPage        |  HTTP  |                |  HTTP  | HostPage         |
 |   name + selfie |------->| /api/auth      |<-------| create-room      |
 |   trick move    |        | /api/create-rm |        |                  |
 | ControllerPage  |  WS    | /api/gen-sprite|  WS    | SkiCanvas        |
 |  L-stick: move  |<------>| WebSocket hub  |<------>| skiRenderer.ts   |
 |  R-stick: aim   |        | physics @ 30Hz |        | particles, HUD   |
 |  score display  |        | snowball system|        | aim arrows       |
 +-----------------+        +----------------+        +------------------+
```

**Server-authoritative.** All physics on server at 30Hz. Clients send input, server broadcasts state.

**Connection resilience:** Heartbeat every 15s, stale detection at 45s, disconnect grace period 5s. Reconnection replaces old socket, cancels pending removal. Mid-game rejoin via `addPlayerToExistingGame()`.

---

## Key Constants (server.js)

```
SKI_CAMERA_SPEED = 18      SKI_MAX_LATERAL_SPEED = 35
SKI_SPEED_VARIANCE = 10    SKI_LERP = 0.7
SKI_WIPEOUT_TICKS = 25     SKI_GAME_DURATION = 60*30 (1800 ticks)
SKI_YETI_LEAD_TIME = 15*30 SKI_YETI_SPEED = 30
SKI_CRASH_PENALTY = 50     SKI_TRICK_POINTS = 100
SKI_FOOD_POINTS = 150      SKI_SNOWBALL_SPEED = 40
SKI_SNOWBALL_COOLDOWN = 60 SKI_SNOWBALL_LIFETIME = 90
SKI_SNOWBALL_RADIUS = 15   SKI_SNOWBALL_HIT_POINTS = 75
SKI_COURSE_WIDTH = 1920    CANVAS_HEIGHT = 1080
```

---

## Sprite System

### Player Sprites
**Format:** 256x64 sprite sheets (4 frames of 64x64). Legacy 192x64 (3 frames) auto-detected.
- Frame 0: Skiing straight (toward viewer)
- Frame 1: Skiing left
- Frame 2: Skiing right
- Frame 3: Trick pose (custom per player)

**Generation:** Gemini API (`gemini-3.1-flash-image-preview`, 512px min resolution).
- Selfie + clothing description + trick move description → wildly creative pixel art character
- Prompt encourages unhinged interpretations (skeleton, emoji, robot, etc.)
- White background removed via BFS flood fill on client
- Default sprite: `/generated/default-sprite.png`

**Pipeline:** JoinPage (selfie + trick text) → sessionStorage → ControllerPage → POST /api/generate-sprite → Gemini → saved to public/generated/ → broadcast via WS

### Obstacle/Food Sprites
Generated via Gemini in same 16-bit pixel art style, single 64x64 frames with white background (removed on client).
- `tree-sprite.png` — snowy pine tree
- `rock-sprite.png` — grey boulder with snow
- `jump-sprite.png` — downhill-facing ski ramp
- `lasagna-sprite.png`, `enchilada-sprite.png`, `sushi-sprite.png` — food pickups with glow

Renderer tries generated sprite first via `drawObstacleSprite()`, falls back to procedural canvas drawing if not loaded.

---

## Rendering (Canvas 2D)

`skiRenderer.ts` — all rendering via CanvasRenderingContext2D:
- Snow gradient background with parallax texture dots
- Obstacles: generated sprites with fallback to procedural (trees, rocks, jumps, food)
- Players: sprite sheets or colored fallback, scale=0.26
- Aim arrow: colored arrow with black outline (80px) on player while aiming, uses `drawAimArrow()`
- Trick animation: scale pulse (1.0 + 0.4*sin), uses frame 3
- Wipeout animation: shake (sin wave ±8px) + drift up
- Snowballs: white circle with black outline + drop shadow + highlight
- Screen-space particle system for jumps (sparkle burst), crashes (snow/debris), snowball impacts
- Floating score popups: world-space anchored, float upward, fade out. Green for +, red for -.
- HUD: timer (top center, red ≤15s), scoreboard (top right, sorted by score)
- All text uses Press Start 2P retro font

---

## Phone Controller UI

`ControllerPage.tsx` — twin-stick layout:
- Header bar: player name, score (PTS), WIPEOUT indicator, LEAVE button, INVITE button
- Playing state: side-by-side square pads (45vmin each, max 280px)
  - Left: `AnalogPadInput` — movement steering with D-pad crosshair guide
  - Right: `SnowballInput` — aim crosshair, auto-fires on 2s cooldown while held, shows cooldown bar
- Both pads track touches by `Touch.identifier` for true simultaneous multi-touch
- Inputs stay visible during wipeout/elimination (never hidden)
- CSS: `touch-action: none`, `overscroll-behavior: none`, `position: fixed` — no scroll/zoom/bounce

**Other pages (all retro-styled with Press Start 2P font):**
- `JoinPage.tsx`: room code, name, clothing description, trick move, selfie capture
- `LobbyOverlay.tsx`: QR code, room code, player list, START RACE button
- `ScoreboardOverlay.tsx`: final standings with gold/silver/bronze, PLAY AGAIN button

---

## Audio (Tone.js)

`music.ts` — 138 BPM electronic background music + sound effects:
- `playJumpSound()`: pink noise whoosh + rising sparkle arpeggio
- `playCrashSound()`: membrane thud + white noise crunch
- `playWipeoutSound()`: descending sawtooth slide
- `playThrowSound()`: pink noise whoosh + sine pew (snowball throw)
- Events detected in HostPage via state diffs (trickTimer/wipeoutTimer transitions, snowball count)

---

## WebSocket Messages

**Client → Server:**
- `game:ski-input { dx, dy }` — movement input (normalized, -1 to 1)
- `game:ski-snowball { dx, dy, power }` — throw snowball
- `game:ski-aim { dx, dy }` — live aim direction (for arrow rendering)
- `player:sprite { spriteUrl }` — sprite URL after generation

**Server → Client:**
- `game:ski-start { courseWidth }` — game started
- `game:ski-state { players, obstacles, snowballs, yeti, cameraY, timeRemaining }` — tick state (30Hz)
- `game:ski-over { standings }` — game ended
- `joined { playerId, roomId, role, players, gamePhase }` — connection confirmed
- `game:lobby` — returned to lobby

---

## File Structure (ski-relevant)

```
server.js                     # All game logic, physics, sprite gen, WebSocket
src/
  rendering/
    skiRenderer.ts            # Canvas renderer, particles, aim arrows, score popups
    spriteRenderer.ts         # Sprite sheet loader, 3/4 frame detection, white BG removal
  audio/music.ts              # Tone.js music + ski sound effects
  pages/
    HostPage.tsx              # TV display, sound events, fullscreen button, test mode
    JoinPage.tsx              # Name, clothing, trick move, selfie
    ControllerPage.tsx        # Twin-stick controller, score, leave/invite
  components/
    host/LobbyOverlay.tsx     # QR code, room code, player list, start button
    host/ScoreboardOverlay.tsx # End-game standings
    controller/AnalogPadInput.tsx  # Multi-touch movement stick
    controller/SnowballInput.tsx   # Multi-touch aim stick with auto-fire
  sprites/api.ts              # Client fetch to /api/generate-sprite
  app.css                     # Global styles, touch-action:none, no-scroll
public/generated/             # Generated sprites (players + obstacles + food)
```

---

## Dev Workflow

```bash
# Build + restart (no hot reload — unreliable in this env)
pkill -f "node server.js" 2>/dev/null; npx vite build && node server.js &
```

Server runs on http://localhost:8000. Test mode: `/#/host?mode=test` (WASD + spacebar).
