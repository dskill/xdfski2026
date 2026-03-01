import { useState, useEffect, useRef, useCallback } from 'react';
import { useWebSocket } from '../network/useWebSocket';
import SkiCanvas from '../components/host/SkiCanvas';
import LobbyOverlay from '../components/host/LobbyOverlay';
import ScoreboardOverlay from '../components/host/ScoreboardOverlay';
import JoinQRBadge from '../components/host/JoinQRBadge';
import AnalogPadInput from '../components/controller/AnalogPadInput';
import SnowballInput from '../components/controller/SnowballInput';
import { startMusic, playJumpSound, playCrashSound, playThrowSound, playFoodPickupSound, playSnowballHitSound } from '../audio/music';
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
  const [isFullscreen, setIsFullscreen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const [levelMeta, setLevelMeta] = useState({ levelNumber: 1, totalLevels: 3 });
  const [upgradeStatus, setUpgradeStatus] = useState<{
    secondsLeft: number;
    picked: { id: string; name: string; upgradeName: string }[];
    pending: { id: string; name: string }[];
  } | null>(null);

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
        setUpgradeStatus(null);
      }),
      addHandler('game:ski-level-start', (msg) => {
        setGamePhase('playing');
        setUpgradeStatus(null);
        setLevelMeta(prev => ({
          levelNumber: (msg as any).levelNumber || prev.levelNumber || 1,
          totalLevels: (msg as any).totalLevels || prev.totalLevels || 3,
        }));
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
            // Detect food pickup: score jumped up without trick/wipeout starting
            const scoreDelta = p.score - pp.score;
            if (scoreDelta > 0 && p.trickTimer === pp.trickTimer && p.wipeoutTimer === 0) {
              if (scoreDelta >= 150) playFoodPickupSound();
              else if (scoreDelta >= 75) playSnowballHitSound();
            }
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
        setLevelMeta(prev => ({
          levelNumber: (msg as any).levelNumber || prev.levelNumber,
          totalLevels: (msg as any).totalLevels || prev.totalLevels,
        }));
        setSkiState(msg as unknown as SkiState);
      }),
      addHandler('game:upgrade-phase', (msg) => {
        setGamePhase('upgrade');
        setUpgradeStatus({
          secondsLeft: (msg as any).secondsLeft || 0,
          picked: (msg as any).picked || [],
          pending: (msg as any).pending || [],
        });
        setLevelMeta(prev => ({
          levelNumber: (msg as any).levelNumber || prev.levelNumber,
          totalLevels: (msg as any).totalLevels || prev.totalLevels,
        }));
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
        setUpgradeStatus(null);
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

  const handleTestSnowball = useCallback((dx: number, dy: number) => {
    send({ type: 'game:ski-snowball', dx, dy, power: 1 });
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

      {gamePhase !== 'lobby' && (
        <div className="absolute top-4 left-1/2 -translate-x-1/2 z-40 px-4 py-2 rounded-md bg-black/45 text-cyan-200 border border-cyan-500/30">
          <p style={{ fontSize: '10px', letterSpacing: '1px' }}>LEVEL {levelMeta.levelNumber}/{levelMeta.totalLevels}</p>
        </div>
      )}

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

      {gamePhase === 'upgrade' && upgradeStatus && (
        <div className="absolute inset-0 bg-black/70 flex items-center justify-center z-40">
          <div className="bg-black/75 border border-cyan-500/40 rounded-md p-6 w-full max-w-lg mx-4">
            <h2 className="text-cyan-300 text-xl mb-2">Level Complete</h2>
            <p className="text-white/70 text-sm mb-4">
              Players are drafting upgrades ({upgradeStatus.secondsLeft}s left)
            </p>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <p className="text-white text-sm mb-2">Picked</p>
                <div className="flex flex-col gap-2">
                  {upgradeStatus.picked.map(p => (
                    <div key={p.id} className="bg-cyan-500/10 border border-cyan-500/30 rounded px-2 py-1 text-xs text-cyan-100">
                      {p.name}: {p.upgradeName}
                    </div>
                  ))}
                  {upgradeStatus.picked.length === 0 && (
                    <p className="text-white/40 text-xs">No picks yet</p>
                  )}
                </div>
              </div>
              <div>
                <p className="text-white text-sm mb-2">Pending</p>
                <div className="flex flex-col gap-2">
                  {upgradeStatus.pending.map(p => (
                    <div key={p.id} className="bg-white/5 border border-white/10 rounded px-2 py-1 text-xs text-white/80">
                      {p.name}
                    </div>
                  ))}
                  {upgradeStatus.pending.length === 0 && (
                    <p className="text-emerald-300 text-xs">Everyone locked in</p>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {gamePhase !== 'lobby' && roomId && (
        <JoinQRBadge roomId={roomId} />
      )}

      {testMode && gamePhase === 'playing' && (
        <div className="absolute bottom-4 left-4 flex gap-2">
          <div className="w-48 h-48 bg-black/30 rounded-2xl backdrop-blur-sm">
            <AnalogPadInput onInput={handleTestAnalog} />
          </div>
          <div className="w-36 h-48 bg-black/30 rounded-2xl backdrop-blur-sm">
            <SnowballInput onThrow={handleTestSnowball} />
          </div>
        </div>
      )}
    </div>
  );
}
