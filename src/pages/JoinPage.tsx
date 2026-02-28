import { useState, useRef } from 'react';
import SelfieCapture from '../components/controller/SelfieCapture';

interface Props {
  initialRoomCode: string;
}

export default function JoinPage({ initialRoomCode }: Props) {
  const [roomCode, setRoomCode] = useState(initialRoomCode.toUpperCase());
  const [name, setName] = useState('');
  const [clothing, setClothing] = useState('');
  const [trickMove, setTrickMove] = useState('');
  const [step, setStep] = useState<'code' | 'selfie'>(initialRoomCode ? 'selfie' : 'code');
  const [error, setError] = useState('');

  const handleSubmitCode = () => {
    if (roomCode.length < 4) {
      setError('Enter a 4-letter room code');
      return;
    }
    if (!name.trim()) {
      setError('Enter your name');
      return;
    }
    setError('');
    setStep('selfie');
  };

  const handleSelfieComplete = (selfieDataUrl: string | null) => {
    if (!name.trim()) {
      setError('Enter your name');
      return;
    }
    if (selfieDataUrl) {
      sessionStorage.setItem('selfie', selfieDataUrl);
    }
    if (clothing.trim()) {
      sessionStorage.setItem('clothingDescription', clothing.trim());
    }
    if (trickMove.trim()) {
      sessionStorage.setItem('trickMove', trickMove.trim());
    }
    sessionStorage.setItem('playerName', name.trim());
    window.location.hash = `/play/${roomCode}`;
  };

  const handleSkipSelfie = () => {
    if (!name.trim()) {
      setError('Enter your name');
      return;
    }
    if (trickMove.trim()) {
      sessionStorage.setItem('trickMove', trickMove.trim());
    }
    sessionStorage.setItem('playerName', name.trim());
    window.location.hash = `/play/${roomCode}`;
  };

  return (
    <div className="flex flex-col items-center justify-center h-full p-6 gap-6">
      <h1 className="text-3xl font-bold text-amber-400">Join Game</h1>

      {step === 'code' && (
        <div className="flex flex-col gap-4 w-full max-w-xs">
          <input
            type="text"
            placeholder="Room Code"
            value={roomCode}
            onChange={e => setRoomCode(e.target.value.toUpperCase().slice(0, 4))}
            className="bg-white/10 border border-white/20 rounded-xl px-4 py-3 text-center text-2xl tracking-widest uppercase text-white placeholder-white/30 focus:outline-none focus:border-amber-400"
            maxLength={4}
            autoFocus
          />
          <input
            type="text"
            placeholder="Your Name"
            value={name}
            onChange={e => setName(e.target.value.slice(0, 16))}
            className="bg-white/10 border border-white/20 rounded-xl px-4 py-3 text-center text-lg text-white placeholder-white/30 focus:outline-none focus:border-amber-400"
            maxLength={16}
          />
          {error && <p className="text-red-400 text-center text-sm">{error}</p>}
          <button
            onClick={handleSubmitCode}
            className="bg-amber-500 hover:bg-amber-400 text-black font-bold py-3 px-6 rounded-xl text-lg transition-colors"
          >
            Next
          </button>
        </div>
      )}

      {step === 'selfie' && (
        <div className="flex flex-col items-center gap-4 w-full max-w-sm">
          <input
            type="text"
            placeholder="Your Name"
            value={name}
            onChange={e => setName(e.target.value.slice(0, 16))}
            className="bg-white/10 border border-white/20 rounded-xl px-4 py-3 text-center text-lg text-white placeholder-white/30 focus:outline-none focus:border-amber-400 w-full"
            maxLength={16}
            autoFocus={!!initialRoomCode}
          />
          <input
            type="text"
            placeholder="What are you wearing? (e.g. red hoodie, sunglasses)"
            value={clothing}
            onChange={e => setClothing(e.target.value.slice(0, 100))}
            className="bg-white/10 border border-white/20 rounded-xl px-4 py-3 text-center text-sm text-white placeholder-white/30 focus:outline-none focus:border-amber-400 w-full"
            maxLength={100}
          />
          <input
            type="text"
            placeholder="Your trick move! (e.g. dabbing, backflip, handstand)"
            value={trickMove}
            onChange={e => setTrickMove(e.target.value.slice(0, 80))}
            className="bg-white/10 border border-cyan-500/30 rounded-xl px-4 py-3 text-center text-sm text-white placeholder-white/30 focus:outline-none focus:border-cyan-400 w-full"
            maxLength={80}
          />
          {error && <p className="text-red-400 text-center text-sm">{error}</p>}
          <p className="text-amber-200/70 text-center">Take a selfie for your pixel art character!</p>
          <SelfieCapture onCapture={handleSelfieComplete} />
          <button
            onClick={handleSkipSelfie}
            className="text-white/50 underline text-sm"
          >
            Skip selfie
          </button>
        </div>
      )}
    </div>
  );
}
