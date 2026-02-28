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
  const [skiScore, setSkiScore] = useState(0);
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
        setSkiScore(0);
        setSkiWipeout(0);
        setSnowballCooldown(0);
      }),
      addHandler('game:ski-state', (msg) => {
        const players = msg.players as Record<string, { alive: boolean; score: number; wipeoutTimer: number }>;
        const pid = playerIdRef.current;
        if (pid && players[pid]) {
          const me = players[pid];
          setSkiAlive(me.alive);
          setSkiScore(me.score);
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
        setSkiScore(0);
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
    <div className="flex flex-col h-full safe-area-inset" style={{ fontFamily: RETRO }}>
      {/* Compact header bar */}
      <div className="flex items-center justify-between w-full px-3 py-2 shrink-0">
        <div className="flex items-center gap-3">
          <p className="text-cyan-400" style={{ fontSize: '10px' }}>{playerName}</p>
          {(status === 'playing' || status === 'eliminated') && (
            <p className="text-white" style={{ fontSize: '14px' }}>{skiScore} PTS</p>
          )}
        </div>
        <div className="flex items-center gap-2">
          {spriteGenerating && (
            <p className="text-purple-400 animate-pulse" style={{ fontSize: '6px' }}>GEN...</p>
          )}
          {skiWipeout > 0 && (
            <p className="text-red-400 animate-pulse" style={{ fontSize: '9px' }}>WIPEOUT!</p>
          )}
          <button
            onClick={handleInvite}
            className="text-white/50 transition-colors shrink-0"
            style={{
              fontSize: '7px',
              border: '2px solid rgba(255,255,255,0.15)',
              borderRadius: '4px',
              padding: '4px 8px',
              background: 'rgba(255,255,255,0.03)',
            }}
          >
            INVITE
          </button>
        </div>
      </div>

      {/* Status messages for non-playing states */}
      {(status === 'connecting' || status === 'waiting' || status === 'game_over') && (
        <div className="flex-1 flex items-center justify-center">
          {status === 'connecting' && (
            <p className="text-white/70 animate-pulse" style={{ fontSize: '12px' }}>CONNECTING...</p>
          )}
          {status === 'waiting' && (
            <p className="text-white/70" style={{ fontSize: '10px' }}>WAITING FOR HOST...</p>
          )}
          {status === 'game_over' && (
            <p className="text-cyan-400" style={{ fontSize: '14px' }}>RACE OVER!</p>
          )}
        </div>
      )}

      {/* Full-area stacked input: Movement pad with snowball overlay */}
      {(status === 'playing' || status === 'eliminated') && (
        <div className="flex-1 relative">
          {canShoot ? (
            <>
              {/* Movement pad takes full area */}
              <div className="absolute inset-0">
                <AnalogPadInput onInput={handleAnalog} />
              </div>
              {/* Snowball throw overlaid in top-right corner */}
              <div className="absolute top-2 right-2" style={{ width: '35%', height: '40%', zIndex: 10 }}>
                <SnowballInput onThrow={handleSnowball} cooldownRemaining={snowballCooldown} />
              </div>
            </>
          ) : (
            <div className="flex items-center justify-center h-full">
              {status === 'playing' && skiWipeout > 0 && (
                <p className="text-white/30" style={{ fontSize: '10px' }}>RECOVERING...</p>
              )}
              {status === 'eliminated' && (
                <p className="text-white/30" style={{ fontSize: '10px' }}>SPECTATING...</p>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
