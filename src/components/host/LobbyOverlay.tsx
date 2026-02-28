import { useEffect, useRef, useState } from 'react';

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
          foreground: '#f59e0b',
          level: 'L',
        });
      }
    });
  }, [roomId]);

  const playerCount = players.filter(p => p.role !== 'host').length;

  return (
    <div className="absolute inset-0 bg-black/80 flex flex-col items-center justify-center gap-6 p-8">
      <h1 className="text-5xl font-bold text-amber-400">X Unofficial DF Ski Trip 2026</h1>
      <p className="text-xl text-amber-200/70">Scan to join from your phone</p>

      {roomId && (
        <div className="flex flex-col items-center gap-4">
          <canvas ref={qrRef} className="rounded-xl" />
          <div className="bg-white/10 rounded-xl px-8 py-4">
            <p className="text-white/50 text-sm text-center">Room Code</p>
            <p className="text-4xl font-bold tracking-[0.3em] text-amber-400">{roomId}</p>
          </div>
          <p className="text-white/40 text-xs">{joinUrl}</p>
        </div>
      )}

      {/* Player list */}
      <div className="flex flex-wrap gap-3 justify-center max-w-lg">
        {players.filter(p => p.role !== 'host').map(p => (
          <div
            key={p.id}
            className="bg-white/10 rounded-lg px-4 py-2 text-white"
          >
            {p.name}
          </div>
        ))}
      </div>

      <p className="text-white/50">{playerCount} player{playerCount !== 1 ? 's' : ''} joined</p>

      <button
        onClick={onStart}
        disabled={playerCount === 0}
        className="bg-green-500 hover:bg-green-400 disabled:bg-gray-600 disabled:cursor-not-allowed text-black font-bold py-4 px-12 rounded-xl text-xl transition-colors"
      >
        Start Game
      </button>
    </div>
  );
}
