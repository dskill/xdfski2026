# Game State Evaluation — 2/28/2026

## Scope
This document captures the current code and runtime architecture for `/home/exedev/xdfski2026`, with emphasis on why multiplayer and sprite generation are working while gameplay quality is not.

Evaluation date: **February 28, 2026**.

---

## Executive Summary
The project is currently a **single-mode ski game** running on a shared WebSocket room model.

What is solid:
- Room creation, auth token flow, join/leave events, and realtime broadcast are functional.
- Selfie capture and server-side Gemini sprite generation pipeline are functional.
- Host and controller screens connect and receive live ski state.

What is not solid:
- Core gameplay feel is weak because control is impulse-based and sparse, wipeout/elimination dynamics are punishing, and join/disconnect behavior in active ski sessions is inconsistent.
- Active code contains a large amount of legacy golf code and types, creating architecture drift and increasing bug risk.
- State/message contracts are only partially typed for ski mode, so many critical paths rely on unchecked casts.

---

## Current Architecture

## Runtime topology
- Single Node process serving HTTP + WebSocket + game simulation: [server.js](/home/exedev/xdfski2026/server.js)
- React/Vite client with hash routes:
  - Host: `/#/host`
  - Join: `/#/join/:code`
  - Controller: `/#/play/:code`

## Backend responsibilities
- HTTP API endpoints:
  - `POST /api/create-room` (room code)
  - `POST /api/auth` (JWT)
  - `POST /api/generate-sprite` (Gemini image generation)
- WebSocket room/session orchestration + game loop tick.
- Ski simulation and obstacle/yeti systems live directly in `server.js`.

## Frontend responsibilities
- Host page lifecycle and overlays: [src/pages/HostPage.tsx](/home/exedev/xdfski2026/src/pages/HostPage.tsx)
- Player controller and slingshot steering: [src/pages/ControllerPage.tsx](/home/exedev/xdfski2026/src/pages/ControllerPage.tsx)
- Ski rendering: [src/rendering/skiRenderer.ts](/home/exedev/xdfski2026/src/rendering/skiRenderer.ts)
- WebSocket client hook: [src/network/useWebSocket.ts](/home/exedev/xdfski2026/src/network/useWebSocket.ts)

## Important architectural reality
The codebase is **hybrid**:
- Ski mode is the only active gameplay path.
- Golf-era physics, types, renderers, and messages still exist and are partially wired.

This increases maintenance cost and makes behavior harder to reason about.

---

## Active Gameplay Loop (Ski)

## Start
- Host sends `game:start` with `mode: 'ski'`: [server.js:1107](/home/exedev/xdfski2026/server.js:1107)
- Server calls `startSki()`: [server.js:696](/home/exedev/xdfski2026/server.js:696)
- Tick loop starts at `30 Hz` via `setInterval`: [server.js:1152](/home/exedev/xdfski2026/server.js:1152)

## Tick
- `skiTick()` updates player physics, camera, obstacle generation, collisions, elimination, yeti, win conditions: [server.js:749](/home/exedev/xdfski2026/server.js:749)
- Broadcast message `game:ski-state`: [server.js:925](/home/exedev/xdfski2026/server.js:925)

## End
- `endSkiGame()` sorts by distance and sends `game:ski-over`: [server.js:941](/home/exedev/xdfski2026/server.js:941)

## Controller input model
- Phone drag emits `game:ski-input` only on release: [src/components/controller/SlingshotInput.tsx](/home/exedev/xdfski2026/src/components/controller/SlingshotInput.tsx)
- Server applies lateral impulse `vx += steer * SKI_IMPULSE_SCALE`: [server.js:1220](/home/exedev/xdfski2026/server.js:1220)

This is not continuous steering; it is intermittent impulse steering.

---

## Message Contract State

## Messages actively used in ski mode
- `joined`
- `player:joined`
- `player:left`
- `game:ski-start`
- `game:ski-state`
- `game:ski-over`
- `game:lobby`
- `game:ski-input`
- `game:restart`
- `player:sprite`

## Contract mismatch
Shared type definitions are golf-oriented and do not strongly model ski messages:
- [src/core/types.ts](/home/exedev/xdfski2026/src/core/types.ts)

Host currently accepts ski state via unchecked cast:
- `setSkiState(msg as unknown as SkiState)`: [src/pages/HostPage.tsx:64](/home/exedev/xdfski2026/src/pages/HostPage.tsx:64)

Result: contract regressions can ship without compile-time detection.

---

## What Is Working Well

1. Multiplayer transport reliability is good.
- Room join/leave and realtime broadcast are straightforward and robust for happy path sessions.

2. Sprite generation pipeline is good.
- Selfie capture, upload, Gemini generation, and sprite broadcast are integrated end-to-end.

3. Rendering stack is adequate.
- Host renders smooth ski state with camera-relative obstacle/player drawing.

4. Build health is currently green.
- `npm run build` succeeds on 2/28/2026.

---

## Gameplay Problems (Prioritized)

## P0: Mid-game join in ski mode creates non-functional players
Evidence:
- Mid-game join creates player via golf `createPlayer()` path: [server.js:1024](/home/exedev/xdfski2026/server.js:1024)
- Ski fields (`alive`, `x`, `y`, `distance`, etc.) are not initialized there.
- `skiTick` skips non-alive players: [server.js:760](/home/exedev/xdfski2026/server.js:760)

Impact:
- New joiners during active ski match can be permanently non-participatory or invalid in scoreboard/state.

## P0: Disconnect handling is golf-oriented and corrupts ski match behavior
Evidence:
- On close, server sets `sunk/atRest` only: [server.js:1257](/home/exedev/xdfski2026/server.js:1257)
- Ski logic depends on `alive` and does not filter by `participants` map.

Impact:
- Disconnected skiers can remain in simulation and affect camera/standings/win conditions until incidental elimination.

## P1: Steering feel is poor due to impulse-only control model
Evidence:
- Input is emitted on drag end, not continuously during drag: [src/components/controller/SlingshotInput.tsx](/home/exedev/xdfski2026/src/components/controller/SlingshotInput.tsx)
- Server applies large per-event impulse scale (`3.0`): [server.js:49](/home/exedev/xdfski2026/server.js:49)

Impact:
- Controls feel jerky, delayed, and hard to correct under pressure.

## P1: Elimination pressure is too abrupt for wipeout recovery
Evidence:
- Player wipeout forces low speed period (`wipeoutTimer` flow): [server.js:764](/home/exedev/xdfski2026/server.js:764)
- Elimination at `cameraY - 200`: [server.js:54](/home/exedev/xdfski2026/server.js:54), [server.js:848](/home/exedev/xdfski2026/server.js:848)

Impact:
- A single wipeout often becomes practical elimination in multiplayer, reducing comeback potential.

## P1: Mode confusion and dead code increase bug surface
Evidence:
- Golf engine/renderer/types remain in active repo and partially in server runtime:
  - [src/engine/physics.ts](/home/exedev/xdfski2026/src/engine/physics.ts)
  - [src/components/host/GameCanvas.tsx](/home/exedev/xdfski2026/src/components/host/GameCanvas.tsx)
  - [src/rendering/canvasRenderer.ts](/home/exedev/xdfski2026/src/rendering/canvasRenderer.ts)

Impact:
- Engineering time goes to context switching and accidental regressions.

## P2: Music lifecycle not tied to game lifecycle
Evidence:
- Music started on ski start: [src/pages/HostPage.tsx:61](/home/exedev/xdfski2026/src/pages/HostPage.tsx:61)
- No corresponding stop on `game_over`/`game:lobby`.

Impact:
- Audio can continue unexpectedly across lifecycle changes.

## P2: WebSocket handler model allows only one exact handler per type per hook instance
Evidence:
- `handlersRef` is `Map<string, WSHandler>` overwrite semantics: [src/network/useWebSocket.ts:11](/home/exedev/xdfski2026/src/network/useWebSocket.ts:11)

Impact:
- If a page later needs multiple listeners for same message type, the later registration silently replaces earlier one.

---

## Architecture Debt and Drift

1. Monolithic server file
- `server.js` contains HTTP API, room/auth, two game modes, and simulation loops.
- Harder to test and change safely.

2. Duplicate constants and diverging source of truth
- Server and client define overlapping constants separately.
- Historical mismatches already exist (golf remnants and stale docs).

3. Weakly typed ski protocol
- Ski contract mostly implied at runtime rather than strongly typed end-to-end.

4. Stale design/debug docs
- `ski-game.md` contains values that no longer match runtime constants (for example older impulse/limit values), so it is no longer a reliable source of truth.

---

## Reproduction Notes For Current Gameplay Failures

1. Mid-game join failure
- Start race with at least one player.
- Join from a new phone after race start.
- Observe: new joiner may connect but not participate correctly in ski simulation.

2. Disconnect distortion
- Start race with multiple players.
- Force disconnect one active player (close tab/network drop).
- Observe: disconnected player can still influence race progression/state.

3. Control feel
- During active race, compare short/long drag releases.
- Observe: steering arrives in bursts rather than smooth control.

4. Wipeout snowball elimination
- Trigger obstacle hit while near pack median.
- Observe: wipeout recovery window often leads directly into elimination margin loss.

---

## Recommended Fix Sequence

## Phase 1 (stabilize correctness)
1. Add explicit ski player initializer for mid-game joins.
2. In ski mode, mark disconnects as `alive = false` and/or remove from active ski simulation set.
3. Normalize race membership logic to connected participants for camera/standings/win checks.

## Phase 2 (improve control feel)
1. Replace release-only impulse with continuous steering state (`steer` held from -1..1, sent at throttled cadence).
2. Reduce impulse spikes and move to acceleration/target-vx model.
3. Tune wipeout recovery and elimination margin to allow comeback.

## Phase 3 (reduce architecture risk)
1. Split server into modules: transport, rooms, ski-game, optional golf legacy.
2. Create ski-specific shared types (`shared/protocol.ts`) consumed by server and client.
3. Remove or isolate unused golf path files from active runtime.

## Phase 4 (observability)
1. Add server debug counters: active players, disconnected still-simulated count, joins during race.
2. Add optional debug overlay for host with per-player velocity/wipeout/alive flags.

---

## Suggested Baseline Metrics
Track these while iterating gameplay:
- Median race duration (seconds)
- Eliminations by cause (`obstacle`, `fell_behind`, `yeti`, `disconnect`)
- Average steering messages per player per second
- Time from wipeout to elimination
- Mid-game join success rate

---

## Current State Verdict
The project has a solid multiplayer + generation foundation, but gameplay quality is being held back by a mix of **simulation tuning issues** and **state management correctness bugs** in ski mode. The fastest path to improvement is:
1. fix ski lifecycle correctness (join/disconnect/player state), then
2. redesign steering from impulse to continuous control, then
3. consolidate architecture around ski-first typed contracts.
