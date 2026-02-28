import { useState, useEffect, useRef, useCallback } from 'react';
import { useWebSocket } from '../network/useWebSocket';
import SkiCanvas from '../components/host/SkiCanvas';
import LobbyOverlay from '../components/host/LobbyOverlay';
import ScoreboardOverlay from '../components/host/ScoreboardOverlay';
import JoinQRBadge from '../components/host/JoinQRBadge';
import AnalogPadInput from '../components/controller/AnalogPadInput';
import SnowballInput from '../components/controller/SnowballInput';
import { startMusic, playJumpSound, playCrashSound, playThrowSound } from '../audio/music';
import type { SkiState } from '../rendering/skiRenderer';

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
  const prevSnowballCountRef = useRef(0);
  const [testSnowballCooldown, setTestSnowballCooldown] = useState(0);
  const testCooldownTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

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
        const players = (msg as any).players as Record<string, { wipeoutTimer: number; trickTimer: number; score: number }>;
        const prev = prevPlayersRef.current;
        for (const [id, p] of Object.entries(players)) {
          const pp = prev[id];
          if (pp) {
            if (p.trickTimer > 0 && pp.trickTimer === 0) playJumpSound();
            if (p.wipeoutTimer > 0 && pp.wipeoutTimer === 0) playCrashSound();
          }
        }
        prevPlayersRef.current = Object.fromEntries(
          Object.entries(players).map(([id, p]) => [id, { wipeoutTimer: p.wipeoutTimer, trickTimer: p.trickTimer, score: p.score }])
        );
        // Detect snowball throw sound (new snowball appeared)
        const snowballs = (msg as any).snowballs as any[] || [];
        if (snowballs.length > prevSnowballCountRef.current) {
          playThrowSound();
        }
        prevSnowballCountRef.current = snowballs.length;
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

  const toggleFullscreen = useCallback(() => {
    if (!document.fullscreenElement) {
      containerRef.current?.requestFullscreen();
    } else {
      document.exitFullscreen();
    }
  }, []);

  useEffect(() => {
    const onChange = () => setIsFullscreen(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  const handleTestAnalog = useCallback((dx: number, dy: number, _magnitude: number) => {
    send({ type: 'game:ski-input', dx, dy });
  }, [send]);

  const handleTestSnowball = useCallback((dx: number, dy: number, power: number) => {
    send({ type: 'game:ski-snowball', dx, dy, power });
    setTestSnowballCooldown(2);
    if (testCooldownTimerRef.current) clearInterval(testCooldownTimerRef.current);
    const startTime = Date.now();
    testCooldownTimerRef.current = setInterval(() => {
      const elapsed = (Date.now() - startTime) / 1000;
      const remaining = 2 - elapsed;
      if (remaining <= 0) {
        setTestSnowballCooldown(0);
        if (testCooldownTimerRef.current) clearInterval(testCooldownTimerRef.current);
        testCooldownTimerRef.current = null;
      } else {
        setTestSnowballCooldown(remaining);
      }
    }, 50);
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
      } else if (event.key === ' ') {
        // Spacebar: throw snowball forward (upward in game coords)
        event.preventDefault();
        send({ type: 'game:ski-snowball', dx: 0, dy: -1, power: 1 });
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
    <div ref={containerRef} className="w-full h-full relative overflow-hidden bg-black">
      <SkiCanvas skiState={skiState} phase={gamePhase} />

      {/* Fullscreen button */}
      <button
        onClick={toggleFullscreen}
        className="absolute top-4 left-4 z-50 bg-black/50 hover:bg-black/70 text-white p-2 rounded-lg transition-colors"
        title={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
      >
        <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth={2}>
          {isFullscreen ? (
            <path strokeLinecap="round" strokeLinejoin="round" d="M9 9V4.5M9 9H4.5M9 9L3.75 3.75M9 15v4.5M9 15H4.5M9 15l-5.25 5.25M15 9h4.5M15 9V4.5M15 9l5.25-5.25M15 15h4.5M15 15v4.5m0-4.5l5.25 5.25" />
          ) : (
            <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 3.75v4.5m0-4.5h4.5m-4.5 0L9 9M3.75 20.25v-4.5m0 4.5h4.5m-4.5 0L9 15M20.25 3.75h-4.5m4.5 0v4.5m0-4.5L15 9m5.25 11.25h-4.5m4.5 0v-4.5m0 4.5L15 15" />
          )}
        </svg>
      </button>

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
        <div className="absolute bottom-4 right-4 flex gap-2">
          <div className="w-48 h-48 bg-black/30 rounded-2xl backdrop-blur-sm">
            <AnalogPadInput onInput={handleTestAnalog} />
          </div>
          <div className="w-36 h-48 bg-black/30 rounded-2xl backdrop-blur-sm">
            <SnowballInput onThrow={handleTestSnowball} cooldownRemaining={testSnowballCooldown} />
          </div>
        </div>
      )}
    </div>
  );
}
