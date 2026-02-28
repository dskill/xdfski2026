import { useState, useEffect, useRef, useCallback } from 'react';
import { useWebSocket } from '../network/useWebSocket';
import SlingshotInput from '../components/controller/SlingshotInput';
import { generateSprite } from '../sprites/api';

interface Props {
  roomCode: string;
}

export default function ControllerPage({ roomCode }: Props) {
  const { send, connect, addHandler } = useWebSocket();
  const [status, setStatus] = useState<'connecting' | 'waiting' | 'playing' | 'sunk' | 'game_over'>('connecting');
  const [playerId, setPlayerId] = useState<string | null>(null);
  const playerIdRef = useRef<string | null>(null);
  const [playerName, setPlayerName] = useState('');
  const [sunk, setSunk] = useState(false);
  const [atRest, setAtRest] = useState(true);
  const [shotCount, setShotCount] = useState(0);
  const [holeNumber, setHoleNumber] = useState(1);
  const [countdown, setCountdown] = useState(0);
  const [phase, setPhase] = useState('lobby');
  const [spriteGenerating, setSpriteGenerating] = useState(false);
  const connectedRef = useRef(false);

  // Connect on mount
  useEffect(() => {
    if (connectedRef.current) return;
    connectedRef.current = true;

    const name = sessionStorage.getItem('playerName') || 'Player';
    setPlayerName(name);

    (async () => {
      const authRes = await fetch('/api/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: name, roomId: roomCode, role: 'player' }),
      });
      const { token, id } = await authRes.json();
      setPlayerId(id);
      playerIdRef.current = id;
      connect(token);

      // Generate sprite from selfie if available
      const selfie = sessionStorage.getItem('selfie');
      if (selfie) {
        const clothingDesc = sessionStorage.getItem('clothingDescription') || undefined;
        setSpriteGenerating(true);
        const spriteUrl = await generateSprite(selfie, id, clothingDesc);
        setSpriteGenerating(false);
        if (spriteUrl) {
          send({ type: 'player:sprite', spriteUrl });
        }
        sessionStorage.removeItem('selfie');
        sessionStorage.removeItem('clothingDescription');
      }
    })();
  }, [roomCode, connect, send]);

  // Message handlers
  useEffect(() => {
    const removers = [
      addHandler('joined', (msg) => {
        setStatus('waiting');
      }),
      addHandler('game:level', (msg) => {
        setStatus('playing');
        setSunk(false);
        setAtRest(true);
        setShotCount(0);
        setHoleNumber(msg.holeNumber as number);
        setPhase('playing');
      }),
      addHandler('game:state', (msg) => {
        const players = msg.players as Record<string, { sunk: boolean; atRest: boolean; shotCount: number }>;
        setPhase(msg.phase as string);
        setCountdown(msg.countdown as number);

        const pid = playerIdRef.current;
        if (pid && players[pid]) {
          const me = players[pid];
          setSunk(me.sunk);
          setAtRest(me.atRest);
          setShotCount(me.shotCount);
          if (me.sunk) setStatus('sunk');
        }
      }),
      addHandler('game:over', () => {
        setStatus('game_over');
        setPhase('game_over');
      }),
      addHandler('game:lobby', () => {
        setStatus('waiting');
        setPhase('lobby');
        setSunk(false);
        setShotCount(0);
      }),
    ];
    return () => removers.forEach(r => r());
  }, [addHandler]);

  const handleShot = useCallback((dx: number, dy: number, power: number) => {
    send({ type: 'game:input', dx, dy, power });
  }, [send]);

  const canShoot = status === 'playing' && !sunk && atRest && (phase === 'playing' || phase === 'countdown');

  const joinUrl = `${window.location.origin}/#/join/${roomCode}`;

  const handleInvite = async () => {
    if (navigator.share) {
      try {
        await navigator.share({ title: 'X Unofficial DF Ski Trip 2026', text: `Join my game!`, url: joinUrl });
      } catch {}
    } else {
      await navigator.clipboard.writeText(joinUrl);
      alert('Invite link copied!');
    }
  };

  return (
    <div className="flex flex-col items-center justify-between h-full p-4 safe-area-inset">
      {/* Header */}
      <div className="flex items-center justify-between w-full">
        <div className="text-left flex-1">
          <p className="text-amber-400 font-bold text-lg">{playerName}</p>
          <p className="text-white/50 text-sm">Room: {roomCode}</p>
          {spriteGenerating && (
            <p className="text-purple-400 text-xs mt-1 animate-pulse">Generating your character...</p>
          )}
        </div>
        <button
          onClick={handleInvite}
          className="bg-white/10 hover:bg-white/20 text-white font-semibold text-sm py-2 px-3 rounded-lg transition-colors flex items-center gap-1.5 shrink-0"
        >
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M18 9v3m0 0v3m0-3h3m-3 0h-3m-2-5a4 4 0 11-8 0 4 4 0 018 0zM3 20a6 6 0 0112 0v1H3v-1z" />
          </svg>
          Invite
        </button>
      </div>

      {/* Status / Game Info */}
      <div className="text-center flex-1 flex flex-col items-center justify-center gap-2">
        {status === 'connecting' && (
          <p className="text-white/70 text-xl animate-pulse">Connecting...</p>
        )}
        {status === 'waiting' && (
          <p className="text-white/70 text-xl">Waiting for host to start...</p>
        )}
        {(status === 'playing' || status === 'sunk') && (
          <>
            <p className="text-amber-400 text-2xl font-bold">Hole {holeNumber}</p>
            <p className="text-white text-4xl font-bold">{shotCount}</p>
            <p className="text-white/50 text-sm">strokes</p>
            {phase === 'countdown' && countdown > 0 && (
              <p className="text-red-400 text-lg font-bold mt-2">{countdown}s remaining</p>
            )}
          </>
        )}
        {status === 'sunk' && (
          <p className="text-green-400 text-xl font-bold mt-2">In the hole!</p>
        )}
        {status === 'game_over' && (
          <p className="text-amber-400 text-2xl font-bold">Game Over!</p>
        )}
      </div>

      {/* Slingshot Input Area */}
      <div className="w-full" style={{ height: '50vh' }}>
        {canShoot ? (
          <SlingshotInput onShot={handleShot} />
        ) : (
          <div className="flex items-center justify-center h-full">
            {status === 'playing' && !atRest && (
              <p className="text-white/30 text-lg">Ball in motion...</p>
            )}
            {status === 'sunk' && (
              <p className="text-white/30 text-lg">Wait for others...</p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
