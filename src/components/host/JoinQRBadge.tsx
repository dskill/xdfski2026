import { useEffect, useRef } from 'react';

interface Props {
  roomId: string;
}

export default function JoinQRBadge({ roomId }: Props) {
  const qrRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const url = `${window.location.origin}/#/join/${roomId}`;
    import('qrious').then((mod) => {
      const QRious = mod.default;
      if (qrRef.current) {
        new QRious({
          element: qrRef.current,
          value: url,
          size: 100,
          backgroundAlpha: 0,
          foreground: '#f59e0b',
          level: 'L',
        });
      }
    });
  }, [roomId]);

  return (
    <div className="absolute bottom-4 right-4 flex items-end gap-2 bg-black/60 backdrop-blur-sm rounded-xl p-2">
      <canvas ref={qrRef} className="rounded-md" style={{ width: 80, height: 80 }} />
      <div className="flex flex-col justify-end pb-1">
        <p className="text-white/50 text-xs">Join</p>
        <p className="text-amber-400 font-bold text-lg tracking-widest">{roomId}</p>
      </div>
    </div>
  );
}
