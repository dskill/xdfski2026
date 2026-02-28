// Canvas and game constants

export const CANVAS_WIDTH = 1920;
export const CANVAS_HEIGHT = 1080;

export const MAX_PLAYERS = 10;
export const TOTAL_HOLES = 9;

// Physics
export const GRAVITY = 0.4;
export const BOUNCE_DAMPING = 0.45;
export const FRICTION = 0.98;
export const REST_THRESHOLD = 0.5;
export const MAX_POWER = 20;
export const BALL_RADIUS = 8;
export const HOLE_RADIUS = 16;

// Terrain generation
export const LEVEL_WIDTH = 1920; // fits exactly on screen
export const TERRAIN_PADDING = 120; // left/right padding for tee and hole

// Server
export const TICK_RATE = 30; // Hz
export const TICK_INTERVAL = 1000 / TICK_RATE;
export const COUNTDOWN_SECONDS = 10;
export const RESULTS_SECONDS = 3;
export const SPRITE_TIMEOUT = 15000;

// Player colors
export const PLAYER_COLORS = [
  '#FF6B6B', '#4ECDC4', '#45B7D1', '#96CEB4',
  '#FFEAA7', '#DDA0DD', '#98D8C8', '#F7DC6F',
  '#BB8FCE', '#85C1E9',
];
