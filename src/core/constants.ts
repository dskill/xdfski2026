// Canvas and game constants

export const CANVAS_WIDTH = 1920;
export const CANVAS_HEIGHT = 1080;

export const MAX_PLAYERS = 10;
export const TOTAL_HOLES = 9;

// Physics
export const GRAVITY = 0.3;
export const BOUNCE_DAMPING = 0.5;
export const FRICTION = 0.985;
export const REST_THRESHOLD = 0.15;
export const MAX_POWER = 20;
export const BALL_RADIUS = 6;
export const HOLE_RADIUS = 14;

// Terrain generation
export const LEVEL_WIDTH = 3000;
export const TERRAIN_GROUND_MIN = 500; // min height from bottom
export const TERRAIN_GROUND_MAX = 800; // max height from bottom
export const TERRAIN_MARGIN = 200; // flat area at tee and hole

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
