// Game state types

export type GamePhase = 'lobby' | 'playing' | 'countdown' | 'results' | 'upgrade' | 'game_over';

export interface Player {
  id: string;
  name: string;
  color: string;
  spriteUrl: string | null;
  scores: number[]; // strokes per hole
  ball: Ball;
  sunk: boolean;
  atRest: boolean;
  shotCount: number;
}

export interface Ball {
  x: number;
  y: number;
  vx: number;
  vy: number;
}

export interface Level {
  seed: number;
  terrain: number[]; // height values sampled every pixel
  teeX: number;
  teeY: number;
  holeX: number;
  holeY: number;
  width: number;
}

export interface GameState {
  phase: GamePhase;
  holeNumber: number;
  totalHoles: number;
  players: Record<string, PlayerState>;
  level: Level | null;
  countdown: number; // seconds remaining in countdown phase
}

export interface PlayerState {
  id: string;
  name: string;
  color: string;
  spriteUrl: string | null;
  ball: Ball;
  sunk: boolean;
  atRest: boolean;
  shotCount: number;
  scores: number[];
}

// WebSocket message types
export interface WSMessage {
  type: string;
  [key: string]: unknown;
}

export type WSHandler = (msg: WSMessage) => void;

// Server → Client messages
export interface JoinedMessage extends WSMessage {
  type: 'joined';
  playerId: string;
  roomId: string;
}

export interface GameLevelMessage extends WSMessage {
  type: 'game:level';
  level: Level;
  holeNumber: number;
}

export interface GameStateMessage extends WSMessage {
  type: 'game:state';
  phase: GamePhase;
  players: Record<string, PlayerState>;
  countdown: number;
  holeNumber: number;
}

export interface GameResultsMessage extends WSMessage {
  type: 'game:results';
  winner: string;
  scores: Record<string, number>;
}

export interface PlayerJoinedMessage extends WSMessage {
  type: 'player:joined';
  player: { id: string; name: string; color: string };
}

export interface PlayerSpriteMessage extends WSMessage {
  type: 'player:sprite';
  playerId: string;
  spriteUrl: string;
}

// Client → Server messages
export interface ShotInput {
  dx: number;
  dy: number;
  power: number;
}
