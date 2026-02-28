import { useState } from 'react';
import SelfieCapture from '../components/controller/SelfieCapture';

const RETRO = "'Press Start 2P', monospace";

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

  const inputStyle = {
    fontFamily: RETRO,
    fontSize: '10px',
    background: 'rgba(255,255,255,0.05)',
    border: '2px solid rgba(255,255,255,0.15)',
    borderRadius: '4px',
    padding: '12px 16px',
    textAlign: 'center' as const,
    color: 'white',
    outline: 'none',
    width: '100%',
  };

  return (
    <div
      className="flex flex-col items-center justify-center h-full p-6 gap-6"
      style={{ fontFamily: RETRO }}
    >
      <h1 style={{ fontSize: '18px', color: '#f59e0b', textShadow: '2px 2px 0 #92400e' }}>
        JOIN GAME
      </h1>

      {step === 'code' && (
        <div className="flex flex-col gap-4 w-full max-w-xs">
          <input
            type="text"
            placeholder="ROOM CODE"
            value={roomCode}
            onChange={e => setRoomCode(e.target.value.toUpperCase().slice(0, 4))}
            style={{ ...inputStyle, fontSize: '18px', letterSpacing: '0.3em', textTransform: 'uppercase' }}
            maxLength={4}
            autoFocus
          />
          <input
            type="text"
            placeholder="YOUR NAME"
            value={name}
            onChange={e => setName(e.target.value.slice(0, 16))}
            style={inputStyle}
            maxLength={16}
          />
          {error && <p style={{ fontSize: '8px', color: '#f87171', textAlign: 'center' }}>{error}</p>}
          <button
            onClick={handleSubmitCode}
            style={{
              fontFamily: RETRO,
              fontSize: '12px',
              padding: '14px 24px',
              background: '#f59e0b',
              color: '#000',
              border: '3px solid #fbbf24',
              borderRadius: '4px',
              cursor: 'pointer',
              letterSpacing: '2px',
              textShadow: '1px 1px 0 rgba(255,255,255,0.3)',
            }}
          >
            NEXT
          </button>
        </div>
      )}

      {step === 'selfie' && (
        <div className="flex flex-col items-center gap-4 w-full max-w-sm">
          <input
            type="text"
            placeholder="YOUR NAME"
            value={name}
            onChange={e => setName(e.target.value.slice(0, 16))}
            style={inputStyle}
            maxLength={16}
            autoFocus={!!initialRoomCode}
          />
          <input
            type="text"
            placeholder="WHAT ARE YOU WEARING?"
            value={clothing}
            onChange={e => setClothing(e.target.value.slice(0, 100))}
            style={{ ...inputStyle, fontSize: '8px' }}
            maxLength={100}
          />
          <input
            type="text"
            placeholder="YOUR TRICK MOVE!"
            value={trickMove}
            onChange={e => setTrickMove(e.target.value.slice(0, 80))}
            style={{ ...inputStyle, fontSize: '8px', borderColor: 'rgba(6,182,212,0.3)' }}
            maxLength={80}
          />
          {error && <p style={{ fontSize: '8px', color: '#f87171', textAlign: 'center' }}>{error}</p>}
          <p style={{ fontSize: '8px', color: 'rgba(251,191,36,0.6)', textAlign: 'center' }}>
            TAKE A SELFIE FOR YOUR PIXEL CHARACTER!
          </p>
          <SelfieCapture onCapture={handleSelfieComplete} />
          <button
            onClick={handleSkipSelfie}
            style={{
              fontFamily: RETRO,
              fontSize: '8px',
              color: 'rgba(255,255,255,0.4)',
              background: 'none',
              border: 'none',
              textDecoration: 'underline',
              cursor: 'pointer',
            }}
          >
            SKIP SELFIE
          </button>
        </div>
      )}
    </div>
  );
}
