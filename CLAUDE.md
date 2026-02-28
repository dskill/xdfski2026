# XDFSKI 2026 - 24-Hour Game Jam

We are building a video game in 24 hours.

## Reference Projects

Two repos are cloned to the home directory for reference and reusable patterns:

- **`/home/exedev/voice-terminal`** - Voice-driven web interface for controlling VMs via Claude Code. React + Vite + Tailwind frontend, Node.js/Express + WebSocket backend. Useful reference for: real-time communication patterns, WebSocket architecture, responsive UI, voice integration.

- **`/home/exedev/clowncar`** - Networked multi-person photo booth with WebRTC, AI background removal, and WebGL compositing. React 19 + TypeScript + Vite + Tailwind frontend, Node.js backend. Useful reference for: WebRTC P2P networking, WebGL/GLSL shaders, MediaPipe AI, canvas rendering, room-based multiplayer, real-time video/graphics pipelines.

## Dev Server

After making code changes, always do an explicit build + server restart:

```bash
pkill -f "node server.js" 2>/dev/null; npx vite build && node server.js &
```

Do NOT use `npm run dev` or `vite build --watch` — the file watcher is unreliable in this environment. Always run an explicit `npx vite build` to guarantee the latest code is compiled, then start the server.

The server runs on **http://localhost:8000**.

## Guidelines

- Move fast. We have 24 hours. Bias toward shipping over perfection.
- Keep the stack simple and web-based (Vite + React/TypeScript + Tailwind is the default unless we decide otherwise).
- Reuse patterns from the reference repos wherever possible.
- Playtest early and often. Get something on screen fast, then iterate.
- Commit frequently with descriptive messages.
