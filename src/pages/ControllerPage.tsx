import { useState, useEffect, useRef, useCallback } from 'react';
import { useWebSocket } from '../network/useWebSocket';
import AnalogPadInput from '../components/controller/AnalogPadInput';
import SnowballInput from '../components/controller/SnowballInput';
import { generateSprite } from '../sprites/api';

const RETRO = "'Press Start 2P', monospace";

interface Props {
  roomCode: string;
}

const SNOWBALL_COOLDOWN_SECS = 2;

export default function ControllerPage({ roomCode }: Props) {
  const { send, connect, addHandler } = useWebSocket();
  const [status, setStatus] = useState<'connecting' | 'waiting' | 'playing' | 'eliminated' | 'game_over'>('connecting');
  const [playerId, setPlayerId] = useState<string | null>(null);
  const playerIdRef = useRef<string | null>(null);
  const [playerName, setPlayerName] = useState('');
  const [spriteGenerating, setSpriteGenerating] = useState(false);
  const [skiDistance, setSkiDistance] = useState(0);
  const [skiAlive, setSkiAlive] = useState(true);
  const [skiWipeout, setSkiWipeout] = useState(0);
  const [snowballCooldown, setSnowballCooldown] = useState(0);
  const cooldownTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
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
        const trickDesc = sessionStorage.getItem('trickMove') || undefined;
        setSpriteGenerating(true);
        const spriteUrl = await generateSprite(selfie, id, clothingDesc, trickDesc);
        setSpriteGenerating(false);
        if (spriteUrl) {
          send({ type: 'player:sprite', spriteUrl });
        }
        sessionStorage.removeItem('selfie');
        sessionStorage.removeItem('clothingDescription');
        sessionStorage.removeItem('trickMove');
      }
    })();
  }, [roomCode, connect, send]);

  // Message handlers
  useEffect(() => {
    const removers = [
      addHandler('joined', () => {
        setStatus('waiting');
      }),
      addHandler('game:ski-start', () => {
        setStatus('playing');
        setSkiAlive(true);
        setSkiDistance(0);
        setSkiWipeout(0);
        setSnowballCooldown(0);
      }),
      addHandler('game:ski-state', (msg) => {
        const players = msg.players as Record<string, { alive: boolean; distance: number; wipeoutTimer: number }>;
        const pid = playerIdRef.current;
        if (pid && players[pid]) {
          const me = players[pid];
          setSkiAlive(me.alive);
          setSkiDistance(me.distance);
          setSkiWipeout(me.wipeoutTimer);
          if (!me.alive) setStatus('eliminated');
        }
      }),
      addHandler('game:ski-over', () => {
        setStatus('game_over');
      }),
      addHandler('game:lobby', () => {
        setStatus('waiting');
        setSkiAlive(true);
        setSkiDistance(0);
      }),
    ];
    return () => removers.forEach(r => r());
  }, [addHandler]);

  const handleAnalog = useCallback((dx: number, dy: number, _magnitude: number) => {
    send({ type: 'game:ski-input', dx, dy });
  }, [send]);

  const handleSnowball = useCallback((dx: number, dy: number, power: number) => {
    send({ type: 'game:ski-snowball', dx, dy, power });
    // Start local cooldown countdown
    setSnowballCooldown(SNOWBALL_COOLDOWN_SECS);
    if (cooldownTimerRef.current) clearInterval(cooldownTimerRef.current);
    const startTime = Date.now();
    cooldownTimerRef.current = setInterval(() => {
      const elapsed = (Date.now() - startTime) / 1000;
      const remaining = SNOWBALL_COOLDOWN_SECS - elapsed;
      if (remaining <= 0) {
        setSnowballCooldown(0);
        if (cooldownTimerRef.current) clearInterval(cooldownTimerRef.current);
        cooldownTimerRef.current = null;
      } else {
        setSnowballCooldown(remaining);
      }
    }, 50);
  }, [send]);

  // Cleanup cooldown timer
  useEffect(() => {
    return () => {
      if (cooldownTimerRef.current) clearInterval(cooldownTimerRef.current);
    };
  }, []);

  const canShoot = status === 'playing' && skiAlive && skiWipeout === 0;

  const joinUrl = `${window.location.origin}/#/join/${roomCode}`;

  const handleInvite = async () => {
    if (navigator.share) {
      try {
        await navigator.share({ title: 'X Unofficial DF Ski Trip 2026', text: `Join my ski race!`, url: joinUrl });
      } catch {}
    } else {
      await navigator.clipboard.writeText(joinUrl);
      alert('Invite link copied!');
    }
  };

  return (
    <div className="flex flex-col items-center justify-between h-full p-4 safe-area-inset" style={{ fontFamily: RETRO }}>
      {/* Header */}
      <div className="flex items-center justify-between w-full">
        <div className="text-left flex-1">
          <p className="text-cyan-400" style={{ fontSize: '12px' }}>{playerName}</p>
          <p className="text-white/50" style={{ fontSize: '8px', marginTop: '4px' }}>ROOM: {roomCode}</p>
          {spriteGenerating && (
            <p className="text-purple-400 mt-1 animate-pulse" style={{ fontSize: '7px' }}>GENERATING SKIER...</p>
          )}
        </div>
        <button
          onClick={handleInvite}
          className="text-white py-2 px-3 transition-colors flex items-center gap-1.5 shrink-0"
          style={{
            fontSize: '8px',
            border: '2px solid rgba(255,255,255,0.2)',
            borderRadius: '4px',
            background: 'rgba(255,255,255,0.05)',
          }}
        >
          <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M18 9v3m0 0v3m0-3h3m-3 0h-3m-2-5a4 4 0 11-8 0 4 4 0 018 0zM3 20a6 6 0 0112 0v1H3v-1z" />
          </svg>
          INVITE
        </button>
      </div>

      {/* Status / Game Info */}
      <div className="text-center flex-1 flex flex-col items-center justify-center gap-2">
        {status === 'connecting' && (
          <p className="text-white/70 animate-pulse" style={{ fontSize: '12px' }}>CONNECTING...</p>
        )}
        {status === 'waiting' && (
          <p className="text-white/70" style={{ fontSize: '10px' }}>WAITING FOR HOST...</p>
        )}
        {(status === 'playing' || status === 'eliminated') && (
          <>
            <p className="text-cyan-400" style={{ fontSize: '14px' }}>SKI RACE</p>
            <p className="text-white" style={{ fontSize: '28px' }}>{Math.floor(skiDistance)}m</p>
            <p className="text-white/50" style={{ fontSize: '8px' }}>DISTANCE</p>
            {skiWipeout > 0 && (
              <p className="text-red-400 mt-2 animate-pulse" style={{ fontSize: '12px' }}>WIPEOUT!</p>
            )}
          </>
        )}
        {status === 'eliminated' && (
          <p className="text-red-400 mt-2" style={{ fontSize: '14px' }}>ELIMINATED</p>
        )}
        {status === 'game_over' && (
          <p className="text-cyan-400" style={{ fontSize: '14px' }}>RACE OVER!</p>
        )}
      </div>

      {/* Split Input Area: Steering (60%) + Snowball (40%) */}
      <div className="w-full flex gap-2" style={{ height: '50vh' }}>
        {canShoot ? (
          <>
            <div className="h-full overflow-hidden" style={{ width: '60%' }}>
              <AnalogPadInput onInput={handleAnalog} />
            </div>
            <div className="h-full overflow-hidden" style={{ width: '40%' }}>
              <SnowballInput onThrow={handleSnowball} cooldownRemaining={snowballCooldown} />
            </div>
          </>
        ) : (
          <div className="flex items-center justify-center h-full w-full">
            {status === 'playing' && skiWipeout > 0 && (
              <p className="text-white/30" style={{ fontSize: '10px' }}>RECOVERING...</p>
            )}
            {status === 'eliminated' && (
              <p className="text-white/30" style={{ fontSize: '10px' }}>SPECTATING...</p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
