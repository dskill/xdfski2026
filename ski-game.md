# Ski Mode — Architecture & Design Reference

## Game Rules

**Concept:** SkiFree-inspired multiplayer downhill skiing party game. Host displays on TV, players join from phones via QR code. 1-minute timed rounds, highest score wins.

**Controls:** Analog pad on phone sets target velocity. Server lerps player velocity toward target (SKI_LERP=0.35). Constant camera scroll at SKI_CAMERA_SPEED=8, players clamped to screen bounds.

**Scoring:** Points-based, 1-minute game duration.
- +100 pts for hitting jumps (trick animation)
- -50 pts for crashing into trees/rocks (wipeout)
- No passive distance points

**Obstacles:** Generated in bands (SKI_OBSTACLE_BAND=400):
- Trees (30%): 90x90 hitbox, 3x render scale, wipeout on collision
- Rocks (20%): 25x25 hitbox, wipeout on collision
- Jumps (50%): 140x140 hitbox, triggers trick animation + points

**Wipeout:** 45 ticks (~1.5s). Player shakes side-to-side + drifts up visually. Cannot steer.

**Yeti:** Spawns once 15s before game end. Chases nearest player at speed 14. On contact: wipeout + penalty. Then flees permanently (yetiState: idle → chasing → fleeing → done).

**Mid-game join:** Players can join during a running game. Initialized with score=0, placed at camera center.

---

## Architecture

```
Phone (Controller)          Server (Node.js)           TV (Host Display)
 +-----------------+        +----------------+        +------------------+
 | JoinPage        |  HTTP  |                |  HTTP  | HostPage         |
 |   name + selfie |------->| /api/auth      |<-------| create-room      |
 |   trick move    |        | /api/create-rm |        |                  |
 | ControllerPage  |  WS    | /api/gen-sprite|  WS    | SkiCanvas        |
 |   analog pad    |<------>| WebSocket hub  |<------>| skiRenderer.ts   |
 |   score display |        | physics @ 30Hz |        | particles, HUD   |
 +-----------------+        +----------------+        +------------------+
```

**Server-authoritative.** All physics on server at 30Hz. Clients send input, server broadcasts state.

---

## Key Constants (server.js)

```
SKI_CAMERA_SPEED = 8       SKI_MAX_LATERAL_SPEED = 14
SKI_SPEED_VARIANCE = 4     SKI_LERP = 0.35
SKI_WIPEOUT_TICKS = 45     SKI_GAME_DURATION = 60*30 (1800 ticks)
SKI_YETI_LEAD_TIME = 15*30 SKI_CRASH_PENALTY = 50
SKI_TRICK_TICKS = 30       SKI_TRICK_POINTS = 100
SKI_COURSE_WIDTH = 1920    CANVAS_HEIGHT = 1080
```

---

## Sprite System

**Format:** 256x64 sprite sheets (4 frames of 64x64). Legacy 192x64 (3 frames) auto-detected.
- Frame 0: Skiing straight (toward viewer)
- Frame 1: Skiing left
- Frame 2: Skiing right
- Frame 3: Trick pose (custom per player)

**Generation:** Gemini API (`gemini-3.1-flash-image-preview`, 512px min resolution).
- Selfie + clothing description + trick move description → wildly creative pixel art character
- Prompt encourages unhinged interpretations (skeleton, emoji, robot, etc.)
- White background removed via BFS flood fill on client
- Default sprite generated on server startup

**Pipeline:** JoinPage (selfie + trick text) → sessionStorage → ControllerPage → POST /api/generate-sprite → Gemini → saved to public/generated/ → broadcast via WS

---

## Rendering (Canvas 2D)

`skiRenderer.ts` — all rendering via CanvasRenderingContext2D:
- Snow gradient background with parallax texture dots
- Obstacles: trees (3x scale triangles), rocks (polygons), jumps (snow mounds with arrow)
- Players: sprite sheets or colored fallback, scale=0.26
- Trick animation: scale pulse (1.0 + 0.4*sin), uses frame 3
- Wipeout animation: shake (sin wave ±8px) + drift up
- Screen-space particle system for jumps (sparkle burst) and crashes (snow/debris)
- HUD: timer (top center, red ≤15s), scoreboard (top right, sorted by score)

---

## Audio (Tone.js)

`music.ts` — 138 BPM electronic background music + sound effects:
- `playJumpSound()`: pink noise whoosh + rising sparkle arpeggio
- `playCrashSound()`: membrane thud + white noise crunch
- `playWipeoutSound()`: descending sawtooth slide
- Events detected in HostPage via state diffs (trickTimer/wipeoutTimer transitions)

---

## File Structure (ski-relevant)

```
server.js                     # All game logic, physics, sprite gen, WebSocket
src/
  rendering/
    skiRenderer.ts            # Canvas renderer, particles, all drawing
    spriteRenderer.ts         # Sprite sheet loader, 3/4 frame detection
  audio/music.ts              # Tone.js music + ski sound effects
  pages/
    HostPage.tsx              # TV display, sound event detection
    JoinPage.tsx              # Name, clothing, trick move, selfie
    ControllerPage.tsx        # Analog pad, sprite generation trigger
  components/
    host/ScoreboardOverlay.tsx # End-game standings
    controller/AnalogPadInput.tsx # Touch/mouse joystick
  sprites/api.ts              # Client fetch to /api/generate-sprite
```
