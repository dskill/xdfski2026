import { useRef, useState, useEffect } from 'react';

interface Props {
  onCapture: (dataUrl: string | null) => void;
}

export default function SelfieCapture({ onCapture }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [captured, setCaptured] = useState<string | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let mounted = true;
    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: 'user', width: 512, height: 512 } })
      .then(s => {
        if (mounted) {
          streamRef.current = s;
          if (videoRef.current) {
            videoRef.current.srcObject = s;
          }
        } else {
          s.getTracks().forEach(t => t.stop());
        }
      })
      .catch(() => { if (mounted) setError('Camera access denied'); });

    return () => {
      mounted = false;
      streamRef.current?.getTracks().forEach(t => t.stop());
    };
  }, []);

  const capture = () => {
    const video = videoRef.current;
    if (!video) return;

    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext('2d')!;

    const vw = video.videoWidth;
    const vh = video.videoHeight;
    const size = Math.min(vw, vh);
    const sx = (vw - size) / 2;
    const sy = (vh - size) / 2;

    ctx.drawImage(video, sx, sy, size, size, 0, 0, 512, 512);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.8);
    setCaptured(dataUrl);

    streamRef.current?.getTracks().forEach(t => t.stop());
  };

  if (error) {
    return (
      <div className="text-center">
        <p className="text-red-400 mb-4">{error}</p>
        <button
          onClick={() => onCapture(null)}
          className="bg-amber-500 text-black font-bold py-3 px-8 rounded-xl"
        >
          Continue without selfie
        </button>
      </div>
    );
  }

  if (captured) {
    return (
      <div className="flex flex-col items-center gap-4">
        <img src={captured} alt="Selfie" className="w-48 h-48 rounded-xl object-cover" />
        <div className="flex gap-3">
          <button
            onClick={() => setCaptured(null)}
            className="bg-white/10 text-white font-bold py-3 px-6 rounded-xl"
          >
            Retake
          </button>
          <button
            onClick={() => onCapture(captured)}
            className="bg-amber-500 text-black font-bold py-3 px-6 rounded-xl"
          >
            Use This
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center gap-4">
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted
        className="w-48 h-48 rounded-xl object-cover bg-black"
        style={{ transform: 'scaleX(-1)' }}
      />
      <button
        onClick={capture}
        className="bg-amber-500 hover:bg-amber-400 text-black font-bold py-3 px-8 rounded-xl text-lg transition-colors"
      >
        Take Photo
      </button>
    </div>
  );
}
