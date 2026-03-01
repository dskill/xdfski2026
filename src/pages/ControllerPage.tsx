import { useState, useEffect, useRef, useCallback } from 'react';
import { useWebSocket } from '../network/useWebSocket';
import AnalogPadInput from '../components/controller/AnalogPadInput';
import SnowballInput from '../components/controller/SnowballInput';
import { generateSprite } from '../sprites/api';

const RETRO = "'Press Start 2P', monospace";

interface Props {
  roomCode: string;
}

interface UpgradeOption {
  id: string;
  name: string;
  rarity: 'common' | 'uncommon' | 'rare';
  description: string;
  isUnlocked: boolean;
  unlockScore: number;
}

export default function ControllerPage({ roomCode }: Props) {
  const { send, connect, addHandler } = useWebSocket();
  const [status, setStatus] = useState<'connecting' | 'waiting' | 'playing' | 'eliminated' | 'upgrade' | 'game_over'>('connecting');
  const [playerId, setPlayerId] = useState<string | null>(null);
  const playerIdRef = useRef<string | null>(null);
  const [playerName, setPlayerName] = useState('');
  const [spriteGenerating, setSpriteGenerating] = useState(false);
  const [skiScore, setSkiScore] = useState(0);
  const [skiAlive, setSkiAlive] = useState(true);
  const [skiWipeout, setSkiWipeout] = useState(0);
  const [upgradeOptions, setUpgradeOptions] = useState<UpgradeOption[]>([]);
  const [upgradeDeadline, setUpgradeDeadline] = useState(0);
  const [pickedUpgradeId, setPickedUpgradeId] = useState<string | null>(null);
  const [levelNumber, setLevelNumber] = useState(1);
  const [totalLevels, setTotalLevels] = useState(3);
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

      const savedSpriteUrl = sessionStorage.getItem('characterSpriteUrl');
      if (savedSpriteUrl) {
        send({ type: 'player:sprite', spriteUrl: savedSpriteUrl });
        sessionStorage.removeItem('characterSpriteUrl');
      }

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
          sessionStorage.setItem('characterSpriteUrl', spriteUrl);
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
      addHandler('joined', (msg) => {
        const gamePhase = (msg as any).gamePhase;
        if (gamePhase === 'playing') {
          setStatus('playing');
        } else if (gamePhase === 'upgrade') {
          setStatus('upgrade');
        } else if (gamePhase === 'game_over') {
          setStatus('game_over');
        } else {
          setStatus('waiting');
        }
      }),
      addHandler('game:ski-start', (msg) => {
        setStatus('playing');
        setSkiAlive(true);
        setSkiScore(0);
        setSkiWipeout(0);
        setUpgradeOptions([]);
        setPickedUpgradeId(null);
        setLevelNumber((msg as any).levelNumber || 1);
        setTotalLevels((msg as any).totalLevels || 3);
      }),
      addHandler('game:ski-level-start', (msg) => {
        setStatus('playing');
        setPickedUpgradeId(null);
        setUpgradeOptions([]);
        setUpgradeDeadline(0);
        setLevelNumber((msg as any).levelNumber || levelNumber);
        setTotalLevels((msg as any).totalLevels || totalLevels);
      }),
      addHandler('game:upgrade-options', (msg) => {
        setStatus('upgrade');
        setPickedUpgradeId(null);
        setUpgradeOptions((msg.options as UpgradeOption[]) || []);
        setUpgradeDeadline((msg.secondsLeft as number) || 0);
        setLevelNumber((msg.levelNumber as number) || levelNumber);
        setTotalLevels((msg.totalLevels as number) || totalLevels);
      }),
      addHandler('game:upgrade-phase', (msg) => {
        if (status !== 'game_over') setStatus('upgrade');
        setUpgradeDeadline((msg.secondsLeft as number) || 0);
        setLevelNumber((msg.levelNumber as number) || levelNumber);
        setTotalLevels((msg.totalLevels as number) || totalLevels);
      }),
      addHandler('game:upgrade-picked', (msg) => {
        const picked = (msg.upgradeId as string) || null;
        if (picked) setPickedUpgradeId(picked);
      }),
      addHandler('game:ski-state', (msg) => {
        if (status === 'waiting') setStatus('playing');
        const players = msg.players as Record<string, { alive: boolean; score: number; wipeoutTimer: number }>;
        const pid = playerIdRef.current;
        if (pid && players[pid]) {
          const me = players[pid];
          setSkiAlive(me.alive);
          setSkiScore(me.score);
          setSkiWipeout(me.wipeoutTimer);
          if (!me.alive) setStatus('eliminated');
        }
        setLevelNumber(((msg as any).levelNumber as number) || levelNumber);
        setTotalLevels(((msg as any).totalLevels as number) || totalLevels);
      }),
      addHandler('game:ski-over', () => {
        setStatus('game_over');
      }),
      addHandler('game:lobby', () => {
        setStatus('waiting');
        setSkiAlive(true);
        setSkiScore(0);
        setUpgradeOptions([]);
        setPickedUpgradeId(null);
      }),
    ];
    return () => removers.forEach(r => r());
  }, [addHandler, status, levelNumber, totalLevels]);

  const handleAnalog = useCallback((dx: number, dy: number, _magnitude: number) => {
    send({ type: 'game:ski-input', dx, dy });
  }, [send]);

  const handleSnowball = useCallback((dx: number, dy: number) => {
    send({ type: 'game:ski-snowball', dx, dy, power: 1 });
  }, [send]);

  const handleAim = useCallback((dx: number, dy: number) => {
    send({ type: 'game:ski-aim', dx, dy });
  }, [send]);

  const handleUpgradePick = useCallback((upgradeId: string) => {
    if (pickedUpgradeId) return;
    setPickedUpgradeId(upgradeId);
    send({ type: 'game:upgrade-pick', upgradeId });
  }, [pickedUpgradeId, send]);

  const handleLeave = () => {
    send({ type: 'player:leave' });
    window.location.hash = `/join/${roomCode}`;
  };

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

  const rarityColor = (rarity: UpgradeOption['rarity']) => {
    if (rarity === 'rare') return '#f59e0b';
    if (rarity === 'uncommon') return '#22d3ee';
    return '#d1d5db';
  };

  return (
    <div className="flex flex-col h-full safe-area-inset" style={{ fontFamily: RETRO }}>
      <div className="flex items-center justify-between w-full px-3 py-1 shrink-0">
        <div className="flex items-center gap-3">
          <p className="text-cyan-400" style={{ fontSize: '10px' }}>{playerName}</p>
          <p className="text-white/70" style={{ fontSize: '8px' }}>LVL {levelNumber}/{totalLevels}</p>
          {(status === 'playing' || status === 'eliminated' || status === 'upgrade') && (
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
            onClick={handleLeave}
            className="text-white/40 transition-colors shrink-0"
            style={{
              fontFamily: RETRO,
              fontSize: '6px',
              border: '2px solid rgba(255,255,255,0.1)',
              borderRadius: '4px',
              padding: '3px 6px',
              background: 'rgba(255,255,255,0.03)',
            }}
          >
            LEAVE
          </button>
          <button
            onClick={handleInvite}
            className="text-white/40 transition-colors shrink-0"
            style={{
              fontFamily: RETRO,
              fontSize: '6px',
              border: '2px solid rgba(255,255,255,0.1)',
              borderRadius: '4px',
              padding: '3px 6px',
              background: 'rgba(255,255,255,0.03)',
            }}
          >
            INVITE
          </button>
        </div>
      </div>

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

      {status === 'upgrade' && (
        <div className="flex-1 overflow-auto px-3 pb-4">
          <div style={{
            border: '2px solid rgba(34,211,238,0.35)',
            borderRadius: '6px',
            padding: '12px',
            background: 'rgba(0,0,0,0.35)',
          }}>
            <p style={{ color: '#22d3ee', fontSize: '10px', marginBottom: '6px' }}>LEVEL BREAK</p>
            <p style={{ color: 'rgba(255,255,255,0.75)', fontSize: '8px', marginBottom: '10px' }}>
              Pick one upgrade {upgradeDeadline > 0 ? `(auto-pick in ${upgradeDeadline}s)` : ''}
            </p>
            <div className="flex flex-col gap-2">
              {upgradeOptions.map(option => (
                <button
                  key={option.id}
                  onClick={() => handleUpgradePick(option.id)}
                  disabled={!!pickedUpgradeId}
                  style={{
                    textAlign: 'left',
                    padding: '10px',
                    borderRadius: '4px',
                    border: `2px solid ${pickedUpgradeId === option.id ? '#22d3ee' : 'rgba(255,255,255,0.12)'}`,
                    background: pickedUpgradeId === option.id ? 'rgba(34,211,238,0.18)' : 'rgba(255,255,255,0.04)',
                    cursor: pickedUpgradeId ? 'default' : 'pointer',
                  }}
                >
                  <p style={{ fontSize: '9px', color: rarityColor(option.rarity) }}>
                    {option.name} {option.isUnlocked ? '' : '(NEW)'}
                  </p>
                  <p style={{ fontSize: '7px', color: 'rgba(255,255,255,0.72)', marginTop: '4px' }}>{option.description}</p>
                  {!option.isUnlocked && (
                    <p style={{ fontSize: '7px', color: 'rgba(255,255,255,0.45)', marginTop: '4px' }}>
                      Unlock requirement: {option.unlockScore} score
                    </p>
                  )}
                </button>
              ))}
              {upgradeOptions.length === 0 && (
                <p style={{ fontSize: '8px', color: 'rgba(255,255,255,0.55)', textAlign: 'center' }}>
                  Waiting for options...
                </p>
              )}
            </div>
            {pickedUpgradeId && (
              <p style={{ color: '#22d3ee', fontSize: '8px', marginTop: '10px', textAlign: 'center' }}>
                Pick locked in. Waiting for others...
              </p>
            )}
          </div>
        </div>
      )}

      {(status === 'playing' || status === 'eliminated') && (
        <div className="flex-1 flex items-center justify-center gap-2 px-2">
          <div style={{ width: '45vmin', height: '45vmin', maxWidth: '280px', maxHeight: '280px' }}>
            <AnalogPadInput onInput={handleAnalog} />
          </div>
          <div style={{ width: '45vmin', height: '45vmin', maxWidth: '280px', maxHeight: '280px' }}>
            <SnowballInput onThrow={handleSnowball} onAim={handleAim} />
          </div>
        </div>
      )}
    </div>
  );
}
