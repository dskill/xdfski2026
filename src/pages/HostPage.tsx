import { useState, useEffect, useRef, useCallback } from 'react';
import { useWebSocket } from '../network/useWebSocket';
import SkiCanvas from '../components/host/SkiCanvas';
import LobbyOverlay from '../components/host/LobbyOverlay';
import ScoreboardOverlay from '../components/host/ScoreboardOverlay';
import JoinQRBadge from '../components/host/JoinQRBadge';
import { startMusic } from '../audio/music';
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
        setSkiState(msg as unknown as SkiState);
      }),
      addHandler('game:ski-over', (msg) => {
        const standings = (msg.standings as { id: string; name: string; color: string; distance: number }[])
          .map(s => ({ ...s, total: s.distance, scores: [s.distance] }));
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
    </div>
  );
}
