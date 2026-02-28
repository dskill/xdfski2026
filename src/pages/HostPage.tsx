import { useState, useEffect, useRef, useCallback } from 'react';
import { useWebSocket } from '../network/useWebSocket';
import GameCanvas from '../components/host/GameCanvas';
import LobbyOverlay from '../components/host/LobbyOverlay';
import ScoreboardOverlay from '../components/host/ScoreboardOverlay';
import CountdownOverlay from '../components/host/CountdownOverlay';
import ResultsOverlay from '../components/host/ResultsOverlay';
import JoinQRBadge from '../components/host/JoinQRBadge';
import { startMusic, playChaosBlast, playSunkSound } from '../audio/music';
import type { PlayerState } from '../core/types';

interface PlayerInfo {
  id: string;
  name: string;
  role: string;
}

interface LevelData {
  terrain: number[];
  terrainStep: number;
  teeX: number;
  teeY: number;
  holeX: number;
  holeY: number;
  width: number;
}

export default function HostPage() {
  const { send, connect, addHandler } = useWebSocket();
  const [roomId, setRoomId] = useState<string | null>(null);
  const [players, setPlayers] = useState<PlayerInfo[]>([]);
  const [gamePhase, setGamePhase] = useState('lobby');
  const [playerStates, setPlayerStates] = useState<Record<string, PlayerState>>({});
  const [level, setLevel] = useState<LevelData | null>(null);
  const [holeNumber, setHoleNumber] = useState(1);
  const [countdown, setCountdown] = useState(0);
  const [results, setResults] = useState<Record<string, { name: string; strokes: number; total: number }> | null>(null);
  const [gameOverStandings, setGameOverStandings] = useState<{ id: string; name: string; color: string; total: number; scores: number[] }[] | null>(null);
  const [sunkMessage, setSunkMessage] = useState<string | null>(null);
  const [chaosMessage, setChaosMessage] = useState<string | null>(null);
  const connectedRef = useRef(false);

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
        setPlayers(msg.players as PlayerInfo[]);
      }),
      addHandler('player:joined', (msg) => {
        const p = msg.player as PlayerInfo;
        setPlayers(prev => [...prev.filter(pp => pp.id !== p.id), p]);
      }),
      addHandler('player:left', (msg) => {
        setPlayers(prev => prev.filter(p => p.id !== msg.playerId));
      }),
      addHandler('game:level', (msg) => {
        setLevel(msg.level as LevelData);
        setHoleNumber(msg.holeNumber as number);
        setGamePhase('playing');
        setResults(null);
        setSunkMessage(null);
        startMusic();
      }),
      addHandler('game:state', (msg) => {
        setPlayerStates(msg.players as Record<string, PlayerState>);
        setGamePhase(msg.phase as string);
        setCountdown(msg.countdown as number);
        setHoleNumber(msg.holeNumber as number);
      }),
      addHandler('game:sunk', (msg) => {
        setSunkMessage(`${msg.playerName} sunk it in ${msg.strokes}!`);
        playSunkSound();
        setTimeout(() => setSunkMessage(null), 3000);
      }),
      addHandler('game:chaos', (msg) => {
        setChaosMessage(`${msg.blasterName} blasted ${msg.victimName}!`);
        playChaosBlast();
        setTimeout(() => setChaosMessage(null), 2000);
      }),
      addHandler('game:results', (msg) => {
        setResults(msg.scores as Record<string, { name: string; strokes: number; total: number }>);
        setGamePhase('results');
      }),
      addHandler('game:over', (msg) => {
        setGameOverStandings(msg.standings as typeof gameOverStandings);
        setGamePhase('game_over');
      }),
      addHandler('game:lobby', () => {
        setGamePhase('lobby');
        setLevel(null);
        setPlayerStates({});
        setGameOverStandings(null);
        setResults(null);
      }),
      addHandler('player:sprite', (msg) => {
        const pid = msg.playerId as string;
        const url = msg.spriteUrl as string;
        // Store in playerStates if player exists, otherwise store in a pending map
        // The 30Hz game:state broadcast will include spriteUrl from server anyway,
        // but update immediately for responsiveness
        setPlayerStates(prev => {
          const updated = { ...prev };
          if (updated[pid]) {
            updated[pid] = { ...updated[pid], spriteUrl: url };
          }
          return updated;
        });
      }),
    ];
    return () => removers.forEach(r => r());
  }, [addHandler]);

  const handleStart = useCallback(() => {
    send({ type: 'game:start' });
  }, [send]);

  const handleRestart = useCallback(() => {
    send({ type: 'game:restart' });
  }, [send]);

  return (
    <div className="w-full h-full relative overflow-hidden bg-black">
      {/* Game canvas — always rendered */}
      <GameCanvas
        players={playerStates}
        level={level}
        holeNumber={holeNumber}
        phase={gamePhase}
        countdown={countdown}
      />

      {/* Overlays */}
      {gamePhase === 'lobby' && (
        <LobbyOverlay
          roomId={roomId}
          players={players}
          onStart={handleStart}
        />
      )}

      {gamePhase === 'countdown' && (
        <CountdownOverlay countdown={countdown} />
      )}

      {gamePhase === 'results' && results && (
        <ResultsOverlay results={results} holeNumber={holeNumber} />
      )}

      {gamePhase === 'game_over' && gameOverStandings && (
        <ScoreboardOverlay standings={gameOverStandings} onRestart={handleRestart} />
      )}

      {/* Persistent join QR — always visible outside lobby (lobby has its own big QR) */}
      {gamePhase !== 'lobby' && roomId && (
        <JoinQRBadge roomId={roomId} />
      )}

      {/* Sunk notification */}
      {sunkMessage && (
        <div className="absolute top-1/3 left-1/2 -translate-x-1/2 bg-amber-500/90 text-black font-bold text-3xl px-8 py-4 rounded-2xl animate-bounce">
          {sunkMessage}
        </div>
      )}

      {/* Chaos notification */}
      {chaosMessage && (
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 bg-red-600/90 text-white font-bold text-2xl px-8 py-4 rounded-2xl animate-bounce">
          {chaosMessage}
        </div>
      )}
    </div>
  );
}
