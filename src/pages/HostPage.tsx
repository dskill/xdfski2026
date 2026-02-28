import { useState, useEffect, useRef, useCallback } from 'react';
import { useWebSocket } from '../network/useWebSocket';
import SkiCanvas from '../components/host/SkiCanvas';
import LobbyOverlay from '../components/host/LobbyOverlay';
import ScoreboardOverlay from '../components/host/ScoreboardOverlay';
import JoinQRBadge from '../components/host/JoinQRBadge';
import AnalogPadInput from '../components/controller/AnalogPadInput';
import { startMusic, playJumpSound, playCrashSound } from '../audio/music';
import type { SkiState } from '../rendering/skiRenderer';
import { spawnJumpParticles } from '../rendering/skiRenderer';

interface PlayerInfo {
  id: string;
  name: string;
  role: string;
}

interface Props {
  testMode?: boolean;
}

export default function HostPage({ testMode = false }: Props) {
  const { send, connect, addHandler } = useWebSocket();
  const [roomId, setRoomId] = useState<string | null>(null);
  const [players, setPlayers] = useState<PlayerInfo[]>([]);
  const [gamePhase, setGamePhase] = useState('lobby');
  const [skiState, setSkiState] = useState<SkiState | null>(null);
  const [gameOverStandings, setGameOverStandings] = useState<{ id: string; name: string; color: string; total: number; scores: number[] }[] | null>(null);
  const connectedRef = useRef(false);
  const testStartRef = useRef(false);
  const [hasJoined, setHasJoined] = useState(false);
  const keyStateRef = useRef({ up: false, down: false, left: false, right: false });
  const testInputInterval = useRef<ReturnType<typeof setInterval> | null>(null);
  const prevPlayersRef = useRef<Record<string, { wipeoutTimer: number; trickTimer: number; score: number }>>({});

  // Create room and connect
  useEffect(() => {
    if (connectedRef.current) return;
    connectedRef.current = true;

    (async () => {
      const res = await fetch('/api/create-room', { method: 'POST' });
      const { roomId: code } = await res.json();
      setRoomId(code);

      const authRes = await fetch('/api/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'Host', roomId: code, role: 'host' }),
      });
      const { token } = await authRes.json();
      connect(token);
    })();
  }, [connect]);

  // Register message handlers
  useEffect(() => {
    const removers = [
      addHandler('joined', (msg) => {
        setHasJoined(true);
        setPlayers(msg.players as PlayerInfo[]);
      }),
      addHandler('player:joined', (msg) => {
        const p = msg.player as PlayerInfo;
        setPlayers(prev => [...prev.filter(pp => pp.id !== p.id), p]);
      }),
      addHandler('player:left', (msg) => {
        setPlayers(prev => prev.filter(p => p.id !== msg.playerId));
      }),
      addHandler('game:ski-start', () => {
        setGamePhase('playing');
        setSkiState(null);
        startMusic();
      }),
      addHandler('game:ski-state', (msg) => {
        // Detect events for sound effects
        const players = (msg as any).players as Record<string, { x: number; y: number; wipeoutTimer: number; trickTimer: number; score: number }>;
        const prev = prevPlayersRef.current;
        for (const [id, p] of Object.entries(players)) {
          const pp = prev[id];
          if (pp) {
            // New trick started (trickTimer went from 0 to > 0)
            if (p.trickTimer > 0 && pp.trickTimer === 0) {
              playJumpSound();
              spawnJumpParticles(p.x, p.y);
            }
            // New wipeout started (wipeoutTimer went from 0 to > 0)
            if (p.wipeoutTimer > 0 && pp.wipeoutTimer === 0) playCrashSound();
          }
        }
        prevPlayersRef.current = Object.fromEntries(
          Object.entries(players).map(([id, p]) => [id, { wipeoutTimer: p.wipeoutTimer, trickTimer: p.trickTimer, score: p.score }])
        );
        setSkiState(msg as unknown as SkiState);
      }),
      addHandler('game:ski-over', (msg) => {
        const standings = (msg.standings as { id: string; name: string; color: string; score: number }[])
          .map(s => ({ ...s, total: s.score, scores: [s.score] }));
        setGameOverStandings(standings);
        setGamePhase('game_over');
      }),
      addHandler('game:lobby', () => {
        setGamePhase('lobby');
        setGameOverStandings(null);
        setSkiState(null);
        testStartRef.current = false;
      }),
    ];
    return () => removers.forEach(r => r());
  }, [addHandler]);

  const handleStart = useCallback(() => {
    send({ type: 'game:start', mode: 'ski' });
  }, [send]);

  const handleRestart = useCallback(() => {
    send({ type: 'game:restart' });
  }, [send]);

  const handleTestAnalog = useCallback((dx: number, dy: number, _magnitude: number) => {
    send({ type: 'game:ski-input', dx, dy });
  }, [send]);

  useEffect(() => {
    if (!testMode || testStartRef.current || !hasJoined || !roomId) return;

    send({
      type: 'game:start',
      mode: 'ski',
      testMode: true,
      testUserName: 'test',
    });

    testStartRef.current = true;
  }, [testMode, hasJoined, roomId, send]);

  useEffect(() => {
    if (!testMode || gamePhase !== 'playing') {
      if (testInputInterval.current) {
        clearInterval(testInputInterval.current);
        testInputInterval.current = null;
      }
      return;
    }

    const sendAxis = () => {
      const keys = keyStateRef.current;
      const dx = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
      const dy = (keys.down ? 1 : 0) - (keys.up ? 1 : 0);

      if (dx === 0 && dy === 0) {
        if (testInputInterval.current) {
          clearInterval(testInputInterval.current);
          testInputInterval.current = null;
        }
        return;
      }

      send({ type: 'game:ski-input', dx, dy });
    };

    const startLoop = () => {
      if (testInputInterval.current) return;
      sendAxis();
      testInputInterval.current = setInterval(sendAxis, 70);
    };

    const stopLoop = () => {
      if (testInputInterval.current) {
        clearInterval(testInputInterval.current);
        testInputInterval.current = null;
      }
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'ArrowLeft' || event.key === 'a' || event.key === 'A') {
        event.preventDefault();
        if (!keyStateRef.current.left) {
          keyStateRef.current.left = true;
          startLoop();
        }
      } else if (event.key === 'ArrowRight' || event.key === 'd' || event.key === 'D') {
        event.preventDefault();
        if (!keyStateRef.current.right) {
          keyStateRef.current.right = true;
          startLoop();
        }
      } else if (event.key === 'ArrowUp' || event.key === 'w' || event.key === 'W') {
        event.preventDefault();
        if (!keyStateRef.current.up) {
          keyStateRef.current.up = true;
          startLoop();
        }
      } else if (event.key === 'ArrowDown' || event.key === 's' || event.key === 'S') {
        event.preventDefault();
        if (!keyStateRef.current.down) {
          keyStateRef.current.down = true;
          startLoop();
        }
      }
    };

    const onKeyUp = (event: KeyboardEvent) => {
      if (event.key === 'ArrowLeft' || event.key === 'a' || event.key === 'A') {
        event.preventDefault();
        keyStateRef.current.left = false;
      } else if (event.key === 'ArrowRight' || event.key === 'd' || event.key === 'D') {
        event.preventDefault();
        keyStateRef.current.right = false;
      } else if (event.key === 'ArrowUp' || event.key === 'w' || event.key === 'W') {
        event.preventDefault();
        keyStateRef.current.up = false;
      } else if (event.key === 'ArrowDown' || event.key === 's' || event.key === 'S') {
        event.preventDefault();
        keyStateRef.current.down = false;
      } else {
        return;
      }

      const hasAnyKey = keyStateRef.current.left || keyStateRef.current.right
        || keyStateRef.current.up || keyStateRef.current.down;
      if (!hasAnyKey) {
        stopLoop();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);

    return () => {
      stopLoop();
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [testMode, gamePhase, send]);

  return (
    <div className="w-full h-full relative overflow-hidden bg-black">
      <SkiCanvas skiState={skiState} phase={gamePhase} />

      {gamePhase === 'lobby' && (
        <LobbyOverlay
          roomId={roomId}
          players={players}
          onStart={handleStart}
        />
      )}

      {gamePhase === 'game_over' && gameOverStandings && (
        <ScoreboardOverlay standings={gameOverStandings} onRestart={handleRestart} />
      )}

      {gamePhase !== 'lobby' && roomId && (
        <JoinQRBadge roomId={roomId} />
      )}

      {testMode && gamePhase === 'playing' && (
        <div className="absolute bottom-4 right-4 w-48 h-48 bg-black/30 rounded-2xl backdrop-blur-sm">
          <AnalogPadInput onInput={handleTestAnalog} />
        </div>
      )}
    </div>
  );
}
