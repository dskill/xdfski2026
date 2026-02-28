import { useEffect, useRef, useState } from 'react';

const RETRO = "'Press Start 2P', monospace";

interface Props {
  roomId: string | null;
  players: { id: string; name: string; role: string }[];
  onStart: () => void;
}

export default function LobbyOverlay({ roomId, players, onStart }: Props) {
  const qrRef = useRef<HTMLCanvasElement>(null);
  const [joinUrl, setJoinUrl] = useState('');

  useEffect(() => {
    if (!roomId) return;

    const url = `${window.location.origin}/#/join/${roomId}`;
    setJoinUrl(url);

    // QR code generation using QRious
    import('qrious').then((mod) => {
      const QRious = mod.default;
      if (qrRef.current) {
        new QRious({
          element: qrRef.current,
          value: url,
          size: 200,
          backgroundAlpha: 0,
          foreground: '#22d3ee',
          level: 'L',
        });
      }
    });
  }, [roomId]);

  const playerCount = players.filter(p => p.role !== 'host').length;

  return (
    <div
      className="absolute inset-0 bg-black/85 flex flex-col items-center justify-center gap-6 p-8"
      style={{ fontFamily: RETRO }}
    >
      <h1 style={{ fontSize: '28px', color: '#22d3ee', textShadow: '3px 3px 0 #0e7490, -1px -1px 0 #000' }}>
        SKI TRIP 2026
      </h1>
      <p style={{ fontSize: '10px', color: 'rgba(165,225,240,0.6)', letterSpacing: '2px' }}>
        SCAN TO JOIN FROM YOUR PHONE
      </p>

      {roomId && (
        <div className="flex flex-col items-center gap-4">
          <canvas ref={qrRef} style={{ borderRadius: '4px' }} />
          <div style={{
            background: 'rgba(255,255,255,0.05)',
            border: '3px solid rgba(255,255,255,0.15)',
            borderRadius: '4px',
            padding: '16px 32px',
          }}>
            <p style={{ fontSize: '8px', color: 'rgba(255,255,255,0.4)', textAlign: 'center', marginBottom: '8px', letterSpacing: '2px' }}>
              ROOM CODE
            </p>
            <p style={{ fontSize: '32px', color: '#22d3ee', letterSpacing: '0.3em', textAlign: 'center', textShadow: '2px 2px 0 rgba(0,0,0,0.5)' }}>
              {roomId}
            </p>
          </div>
          <p style={{ fontSize: '7px', color: 'rgba(255,255,255,0.3)' }}>{joinUrl}</p>
        </div>
      )}

      {/* Player list */}
      <div className="flex flex-wrap gap-3 justify-center max-w-lg">
        {players.filter(p => p.role !== 'host').map(p => (
          <div
            key={p.id}
            style={{
              background: 'rgba(255,255,255,0.05)',
              border: '2px solid rgba(255,255,255,0.15)',
              borderRadius: '4px',
              padding: '8px 16px',
              color: 'white',
              fontSize: '10px',
            }}
          >
            {p.name}
          </div>
        ))}
      </div>

      <p style={{ fontSize: '9px', color: 'rgba(255,255,255,0.4)', letterSpacing: '1px' }}>
        {playerCount} PLAYER{playerCount !== 1 ? 'S' : ''} JOINED
      </p>

      <button
        onClick={onStart}
        disabled={playerCount === 0}
        style={{
          fontFamily: RETRO,
          fontSize: '14px',
          padding: '16px 48px',
          background: playerCount === 0 ? '#374151' : '#06b6d4',
          color: playerCount === 0 ? '#6b7280' : '#000',
          border: `3px solid ${playerCount === 0 ? '#4b5563' : '#22d3ee'}`,
          borderRadius: '4px',
          cursor: playerCount === 0 ? 'not-allowed' : 'pointer',
          textShadow: playerCount === 0 ? 'none' : '1px 1px 0 rgba(255,255,255,0.3)',
          letterSpacing: '2px',
          transition: 'all 150ms',
        }}
      >
        START RACE
      </button>
    </div>
  );
}
