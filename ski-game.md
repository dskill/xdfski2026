# Ski Mode — Architecture & Debug Reference

## Game Rules

**Concept:** SkiFree-inspired multiplayer downhill skiing. Players ski down an infinite slope, dodging obstacles. The world scrolls downward (Y increases = further downhill). Last player standing wins (or highest distance at the limit).

**Controls:** Players use a slingshot drag on their phone, but only horizontal drag affects steering (`vx`). Vertical drag is ignored. The slingshot is always active (no "at rest" gating like golf).

**Scoring:** Distance survived in world-Y units (displayed as "meters"). Higher = better. Game ends when:
- All players eliminated (0 alive)
- Only 1 player remains (if started with 2+)
- Any player exceeds `SKI_DISTANCE_LIMIT` (currently 5000)

**Obstacles:**
- Trees (60% chance): 30x30 hitbox, wipeout on collision
- Rocks (25% chance): 25x25 hitbox, wipeout on collision
- Jumps (15% chance): 40x20 hitbox, boosts vy by 5 on collision

**Wipeout:** Sets `wipeoutTimer = 45` ticks (~1.5s at 30Hz). During wipeout: vx zeroed, vy set to 1, player drifts slowly. Player cannot steer during wipeout. After timer expires, normal physics resume.

**Elimination:** If `player.y < cameraY - SKI_ELIMINATION_MARGIN` (200px), the player is eliminated. This means they fell too far behind the camera's top edge.

**Yeti:** When any alive player's distance exceeds `SKI_YETI_SPAWN` (2000), a yeti spawns at the center of the course above the camera. Yeti moves toward the nearest alive player at speed 8. If yeti reaches within 40px of a player, that player is eliminated.

---

## Architecture

### Server (`server.js`)

**Tick rate:** 30Hz (`TICK_INTERVAL = 1000/30 ≈ 33ms`)

**Constants:**
```
SKI_GRAVITY = 0.15        // added to vy each tick
SKI_DRAG = 0.995          // multiplied to vy each tick
SKI_LATERAL_DRAG = 0.96   // multiplied to vx each tick
SKI_MAX_SPEED = 15        // vy cap
SKI_IMPULSE_SCALE = 0.3   // slingshot input multiplier
SKI_WIPEOUT_TICKS = 45    // ~1.5s stun
SKI_COURSE_WIDTH = 1920   // horizontal bounds
SKI_OBSTACLE_BAND = 400   // vertical spacing between obstacle generation bands
SKI_DISTANCE_LIMIT = 5000 // game ends when any player reaches this
SKI_ELIMINATION_MARGIN = 200  // px behind camera top = eliminated
SKI_YETI_SPAWN = 2000     // yeti appears when max distance exceeds this
CANVAS_HEIGHT = 1080      // used for camera offset calculation
```

**Player state (initialized in `startSki`):**
```
{ x: ~960, y: 100, vx: 0, vy: 2, alive: true, distance: 0, wipeoutTimer: 0 }
```

**Physics per tick (in `skiTick`):**
1. If wipeoutTimer > 0: decrement timer, drift (vy *= 0.98, vx *= 0.9), move
2. Else: vy += GRAVITY, cap at MAX_SPEED, vy *= DRAG, vx *= LATERAL_DRAG, move
3. Clamp x to [0, COURSE_WIDTH]
4. `distance = Math.floor(player.y)` — **distance IS world Y position in pixels**

**Camera:**
```
cameraY = median(alive players' y) - CANVAS_HEIGHT * 0.3
```
Camera leads the group — the median player sits at 30% from the top of the screen.

**Obstacle generation:**
- `obstacleGenY` starts at 800 (giving players 800px of clear slope)
- While `obstacleGenY < cameraY + CANVAS_HEIGHT + 400`: generate a band, increment by `SKI_OBSTACLE_BAND`
- Each band: 2-4 random obstacles placed within the band's vertical range

**Collision:** AABB check, player hitbox 20x20 centered on (x, y). On hit: obstacle removed (`obs.hit = true`), player either wipes out or gets jump boost.

**Broadcast (`game:ski-state`):**
```json
{
  "type": "game:ski-state",
  "players": { "<id>": { "id", "x", "y", "vx", "vy", "alive", "distance", "wipeoutTimer", "name", "color", "spriteUrl" } },
  "obstacles": [{ "type", "x", "y" }],  // only visible ones near camera
  "yeti": { "x", "y" } | null,
  "cameraY": <number>
}
```

### Client renderer (`src/rendering/skiRenderer.ts`)

Draws everything relative to cameraY:
- `screenY = worldY - cameraY` for all objects
- Snow gradient background with parallax texture dots
- Obstacles: trees (green triangles), rocks (gray polygons), jumps (brown trapezoids with ^ arrow)
- Players: sprite (3 frames: straight/left/right) or fallback colored circle+body, rotated during wipeout
- Yeti: large gray body with red eyes, "YETI" label
- HUD: distance counter (top-left), alive count (top-right), mini-scoreboard

### Client components

- `SkiCanvas.tsx`: RAF render loop, passes `skiState` ref to `renderSkiFrame()`
- `HostPage.tsx`: Manages room, listens for `game:ski-start`, `game:ski-state`, `game:ski-over`
- `ControllerPage.tsx`: Slingshot always active when alive + not wiped out, sends normalized horizontal steering in `game:ski-input` (vertical ignored)
- `ScoreboardOverlay.tsx`: Shows distance-sorted standings on game over

---

## Known Issues / Debug Notes

### 1. Distance units are raw world-Y pixels
`distance = Math.floor(player.y)` — so "2637m" means the player's Y coordinate reached 2637 pixels. At 30Hz with steady-state vy ≈ 15 (max speed), the player moves 15px/tick = 450px/second. So 5000 "meters" (pixels) takes ~11 seconds at full speed. **The "distance" displayed as meters is really pixels, and the scale feels wrong — 5000px is not a long race.**

**Possible fix:** Either scale distance for display (`distance = Math.floor(player.y / 10)`) and raise the limit, OR increase the actual world scale so the game runs longer. The current physics means the player reaches terminal velocity very quickly (~2 seconds) and then the distance limit is hit in ~11 seconds total.

### 2. Speed analysis
- Start: vy = 2
- Each tick: vy += 0.15, then vy *= 0.995
- Steady state (where gravity = drag): `0.15 = vy * (1 - 0.995) = vy * 0.005` → vy = 30. But capped at 15.
- So player hits vy=15 cap very quickly (within ~100 ticks / 3.3 seconds)
- At vy=15, player moves 15px/tick = 450px/sec
- Time to reach 5000px from start (y=100): (5000-100)/450 ≈ **10.9 seconds**
- The game effectively lasts about 11 seconds at max. That's the "ends really quickly" bug.

### 3. Yeti spawns at distance 2000 but may not be visible
Yeti spawns at `{ x: COURSE_WIDTH/2, y: cameraY - 100 }` — this is 100px above the visible camera window, so it starts off-screen. With speed 8px/tick vs player 15px/tick, it can be outrun by healthy players and only catches someone who has already slowed from wipeouts.

### 4. Distance display
The renderer shows `maxDistance` in the HUD — this is the MAXIMUM distance of all alive players. Individual player distances shown in the mini-scoreboard. The controller shows the player's own distance.

---

## Suggested Fixes

1. **Scale distance for display**: `displayDistance = Math.floor(player.y / 10)` and set `SKI_DISTANCE_LIMIT = 50000` (or more). This makes "meters" feel like real distance while keeping the same physics.
2. **Or slow down the physics**: Reduce `SKI_MAX_SPEED` to 5-8 and `SKI_GRAVITY` to 0.05, giving the game more real-time duration.
3. **Yeti speed**: Should be faster than player max speed (e.g., 16-18) so it actually catches people.
4. **Yeti spawn position**: Keep spawn visible/engaging by placing it inside or just above the visible area, e.g. `y: ski.cameraY + 120` and/or a `CANVAS_HEIGHT`-relative offset. It should still move downhill (increasing world Y toward players) so it can close distance over time.
