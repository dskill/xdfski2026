import { useState, useEffect, useRef, useCallback } from 'react';
import { useWebSocket } from '../network/useWebSocket';
import AnalogPadInput from '../components/controller/AnalogPadInput';
import SkiCanvas from '../components/host/SkiCanvas';
import { generateSprite } from '../sprites/api';
import type { SkiState } from '../rendering/skiRenderer';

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
  cost?: number;
}

interface ActiveUpgrade {
  id: string;
  name: string;
  rarity: 'common' | 'uncommon' | 'rare';
  stacks: number;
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
  const [skiState, setSkiState] = useState<SkiState | null>(null);
  const [upgradeOptions, setUpgradeOptions] = useState<UpgradeOption[]>([]);
  const [upgradeDeadline, setUpgradeDeadline] = useState(0);
  const [pickedUpgradeId, setPickedUpgradeId] = useState<string | null>(null);
  const [levelNumber, setLevelNumber] = useState(1);
  const [totalLevels, setTotalLevels] = useState(3);
  const [activeUpgrades, setActiveUpgrades] = useState<ActiveUpgrade[]>([]);
  const [isCaptain, setIsCaptain] = useState(false);
  const [shop, setShop] = useState<{ lifetimePoints: number; upgrades: Array<ActiveUpgrade & { description: string; cost: number; owned: boolean; affordable: boolean }> } | null>(null);
  const [buyingUpgradeId, setBuyingUpgradeId] = useState<string | null>(null);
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

      const savedSpriteUrl = sessionStorage.getItem('characterSpriteUrl');
      connect(token, () => {
        if (savedSpriteUrl) {
          send({ type: 'player:sprite', spriteUrl: savedSpriteUrl });
          sessionStorage.removeItem('characterSpriteUrl');
        }
      });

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
        const pid = playerIdRef.current;
        const captainId = (msg as any).captainId as string | null;
        setIsCaptain(Boolean((msg as any).canControlGame) || (pid && captainId === pid));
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
        setSkiState(null);
        setUpgradeOptions([]);
        setPickedUpgradeId(null);
        setActiveUpgrades([]);
        setShop(null);
        setLevelNumber((msg as any).levelNumber || 1);
        setTotalLevels((msg as any).totalLevels || 3);
      }),
      addHandler('room:captain', (msg) => {
        const pid = playerIdRef.current;
        setIsCaptain(Boolean(pid && (msg as any).captainId === pid));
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
        setActiveUpgrades((msg.currentUpgrades as ActiveUpgrade[]) || []);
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
        const upgrades = (msg.currentUpgrades as ActiveUpgrade[]) || null;
        if (upgrades) setActiveUpgrades(upgrades);
      }),
      addHandler('game:ski-state', (msg) => {
        if (status === 'waiting') setStatus('playing');
        setSkiState(msg as unknown as SkiState);
        const players = msg.players as Record<string, { alive: boolean; score: number; wipeoutTimer: number }>;
        const pid = playerIdRef.current;
        if (pid && players[pid]) {
          const me = players[pid] as { alive: boolean; score: number; wipeoutTimer: number; runUpgrades?: ActiveUpgrade[] };
          setSkiAlive(me.alive);
          setSkiScore(me.score);
          setSkiWipeout(me.wipeoutTimer);
          setActiveUpgrades(me.runUpgrades || []);
          if (!me.alive) setStatus('eliminated');
        }
        setLevelNumber(((msg as any).levelNumber as number) || levelNumber);
        setTotalLevels(((msg as any).totalLevels as number) || totalLevels);
      }),
      addHandler('game:ski-over', () => {
        setStatus('game_over');
      }),
      addHandler('game:shop', (msg) => {
        setShop({
          lifetimePoints: Number((msg as any).lifetimePoints || 0),
          upgrades: ((msg as any).upgrades || []) as Array<ActiveUpgrade & { description: string; cost: number; owned: boolean; affordable: boolean }>,
        });
        setBuyingUpgradeId(null);
      }),
      addHandler('game:lobby', () => {
        setStatus('waiting');
        setSkiAlive(true);
        setSkiScore(0);
        setSkiState(null);
        setUpgradeOptions([]);
        setPickedUpgradeId(null);
        setActiveUpgrades([]);
        setShop(null);
      }),
    ];
    return () => removers.forEach(r => r());
  }, [addHandler, status, levelNumber, totalLevels]);

  const handleAnalog = useCallback((dx: number, dy: number, _magnitude: number) => {
    send({ type: 'game:ski-input', dx, dy });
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

  const handleStartFromPhone = () => {
    send({ type: 'game:start', mode: 'ski' });
  };

  const handleRestartFromPhone = () => {
    send({ type: 'game:restart' });
  };

  const handleBuyUpgrade = (upgradeId: string) => {
    if (buyingUpgradeId) return;
    setBuyingUpgradeId(upgradeId);
    send({ type: 'game:shop-buy', upgradeId });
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

  const isActivePlay = status === 'playing' || status === 'eliminated';
  const portraitViewportStyle = {
    width: '100vw',
    height: '100vh',
  };

  return (
    <div className="fixed inset-0 overflow-hidden bg-black">
      <div className="absolute inset-0" style={portraitViewportStyle}>
        <div className={`flex flex-col w-full h-full safe-area-inset ${isActivePlay ? 'bg-black' : ''}`} style={{ fontFamily: RETRO }}>
      {!isActivePlay && (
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
      )}

      {(status === 'connecting' || status === 'waiting' || status === 'game_over') && (
        <div className="flex-1 flex items-center justify-center">
          {status === 'connecting' && (
            <p className="text-white/70 animate-pulse" style={{ fontSize: '12px' }}>CONNECTING...</p>
          )}
          {status === 'waiting' && (
            <div className="flex flex-col items-center gap-3">
              <p className="text-white/70" style={{ fontSize: '10px' }}>{isCaptain ? 'YOU CAN START THE RACE' : 'WAITING FOR LEAD PLAYER...'}</p>
              {isCaptain && (
                <button
                  onClick={handleStartFromPhone}
                  style={{
                    fontFamily: RETRO,
                    fontSize: '10px',
                    padding: '10px 16px',
                    borderRadius: '4px',
                    border: '2px solid #22d3ee',
                    background: '#06b6d4',
                    color: '#04121a',
                  }}
                >
                  START RACE
                </button>
              )}
            </div>
          )}
          {status === 'game_over' && (
            <div className="w-full max-w-sm px-3 flex flex-col gap-3">
              <p className="text-cyan-400 text-center" style={{ fontSize: '14px' }}>RACE OVER!</p>
              {shop && (
                <div style={{ border: '2px solid rgba(34,211,238,0.3)', borderRadius: '6px', padding: '10px' }}>
                  <p style={{ fontSize: '8px', color: 'rgba(165,225,240,0.8)' }}>LIFETIME POINTS: {shop.lifetimePoints}</p>
                  <div className="flex flex-col gap-2 mt-2 max-h-52 overflow-auto">
                    {shop.upgrades.map(upgrade => (
                      <button
                        key={upgrade.id}
                        disabled={upgrade.owned || !upgrade.affordable || buyingUpgradeId === upgrade.id}
                        onClick={() => handleBuyUpgrade(upgrade.id)}
                        style={{
                          textAlign: 'left',
                          borderRadius: '4px',
                          padding: '8px',
                          border: '1px solid rgba(255,255,255,0.18)',
                          background: 'rgba(255,255,255,0.04)',
                          color: 'white',
                          opacity: upgrade.owned ? 0.5 : 1,
                        }}
                      >
                        <p style={{ fontSize: '8px', color: rarityColor(upgrade.rarity) }}>
                          {upgrade.name} {upgrade.owned ? '(OWNED)' : ''}
                        </p>
                        <p style={{ fontSize: '7px', color: 'rgba(255,255,255,0.7)' }}>{upgrade.description}</p>
                        <p style={{ fontSize: '7px', color: upgrade.affordable || upgrade.owned ? '#86efac' : '#fca5a5' }}>
                          Cost: {upgrade.cost}
                        </p>
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {isCaptain && (
                <button
                  onClick={handleRestartFromPhone}
                  style={{
                    fontFamily: RETRO,
                    fontSize: '10px',
                    padding: '10px 16px',
                    borderRadius: '4px',
                    border: '2px solid #22d3ee',
                    background: '#06b6d4',
                    color: '#04121a',
                  }}
                >
                  PLAY AGAIN
                </button>
              )}
            </div>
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
              {activeUpgrades.length > 0 && (
                <div style={{ padding: '8px', border: '1px solid rgba(255,255,255,0.12)', borderRadius: '4px' }}>
                  <p style={{ fontSize: '7px', color: 'rgba(255,255,255,0.6)', marginBottom: '6px' }}>CURRENT UNLOCKS</p>
                  <div className="flex flex-wrap gap-1">
                    {activeUpgrades.map(upgrade => (
                      <span
                        key={upgrade.id}
                        style={{
                          fontSize: '7px',
                          padding: '3px 6px',
                          borderRadius: '4px',
                          border: '1px solid rgba(255,255,255,0.2)',
                          color: rarityColor(upgrade.rarity),
                        }}
                      >
                        {upgrade.name} x{upgrade.stacks}
                      </span>
                    ))}
                  </div>
                </div>
              )}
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
                      Cost: {option.cost || 0} points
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

      {isActivePlay && (
        <div className="fixed inset-0 z-40 bg-black overflow-hidden" style={portraitViewportStyle}>
          <div className="absolute inset-0">
            <div className="absolute inset-0">
              <SkiCanvas skiState={skiState} phase={status} fillMode="cover" />
            </div>

            <div
              className="absolute top-0 left-0 right-0 z-20 flex items-center justify-between gap-2 pointer-events-none"
              style={{
                paddingTop: 'calc(env(safe-area-inset-top, 0px) + 8px)',
                paddingLeft: 'calc(env(safe-area-inset-left, 0px) + 10px)',
                paddingRight: 'calc(env(safe-area-inset-right, 0px) + 10px)',
              }}
            >
              <div style={{ background: 'rgba(0,0,0,0.38)', border: '1px solid rgba(255,255,255,0.25)', borderRadius: '999px', padding: '4px 10px' }}>
                <p style={{ fontSize: '9px', color: '#67e8f9' }}>{playerName}</p>
              </div>
              <div className="flex items-center gap-2">
                <div style={{ background: 'rgba(0,0,0,0.38)', border: '1px solid rgba(255,255,255,0.25)', borderRadius: '999px', padding: '4px 10px' }}>
                  <p style={{ fontSize: '10px', color: 'white' }}>{skiScore} PTS</p>
                </div>
                <div style={{ background: 'rgba(0,0,0,0.38)', border: '1px solid rgba(255,255,255,0.25)', borderRadius: '999px', padding: '4px 10px' }}>
                  <p style={{ fontSize: '8px', color: 'rgba(255,255,255,0.82)' }}>LVL {levelNumber}/{totalLevels}</p>
                </div>
              </div>
            </div>

            {skiWipeout > 0 && (
              <div className="absolute top-14 left-1/2 -translate-x-1/2 z-20 pointer-events-none">
                <p style={{ fontSize: '10px', color: '#fca5a5', background: 'rgba(0,0,0,0.4)', borderRadius: '6px', padding: '4px 8px' }}>
                  WIPEOUT!
                </p>
              </div>
            )}

            <div
              className="absolute z-30"
              style={{
                right: 'calc(env(safe-area-inset-right, 0px) + 10px)',
                bottom: 'calc(env(safe-area-inset-bottom, 0px) + 10px)',
                width: 'min(36vw, 260px)',
                height: 'min(36vw, 260px)',
                opacity: 0.9,
              }}
            >
              <AnalogPadInput onInput={handleAnalog} />
            </div>
          </div>
        </div>
      )}
        </div>
      </div>
    </div>
  );
}
