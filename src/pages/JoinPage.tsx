import { useEffect, useState } from 'react';
import SelfieCapture from '../components/controller/SelfieCapture';

const RETRO = "'Press Start 2P', monospace";

interface Props {
  initialRoomCode: string;
}

interface CharacterSummary {
  name: string;
  lifetimePoints: number;
  runsPlayed: number;
  unlockCount: number;
  spriteUrl?: string | null;
}

export default function JoinPage({ initialRoomCode }: Props) {
  const [roomCode, setRoomCode] = useState(initialRoomCode.toUpperCase());
  const [name, setName] = useState('');
  const [clothing, setClothing] = useState('');
  const [trickMove, setTrickMove] = useState('');
  const [step, setStep] = useState<'code' | 'selfie'>('code');
  const [error, setError] = useState('');
  const [characters, setCharacters] = useState<CharacterSummary[]>([]);
  const [loadingCharacters, setLoadingCharacters] = useState(false);
  const [submittingCharacter, setSubmittingCharacter] = useState(false);

  const loadCharacters = async () => {
    setLoadingCharacters(true);
    try {
      const res = await fetch('/api/characters?limit=60');
      const json = await res.json();
      setCharacters(Array.isArray(json.characters) ? json.characters : []);
    } catch {
      setCharacters([]);
    } finally {
      setLoadingCharacters(false);
    }
  };

  useEffect(() => {
    loadCharacters();
  }, []);

  const handleSubmitCode = async () => {
    if (roomCode.length < 4) {
      setError('Enter a 4-letter room code');
      return;
    }
    const normalized = name.trim().slice(0, 24);
    if (!normalized) {
      setError('Choose or create a character name');
      return;
    }

    setSubmittingCharacter(true);
    try {
      const res = await fetch('/api/characters/select', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: normalized }),
      });
      if (!res.ok) {
        setError('Unable to load character profile');
        return;
      }
      const profile = await res.json();
      const profileName = profile.name || normalized;
      const wasExisting = characters.some(c => c.name === profileName);
      sessionStorage.setItem('playerName', profile.name || normalized);
      setName(profile.name || normalized);
      if (wasExisting) {
        // Existing characters should jump straight in and reuse their persisted sprite.
        sessionStorage.setItem('characterSpriteUrl', profile?.spriteUrl || '/generated/default-sprite.png');
        sessionStorage.removeItem('selfie');
        sessionStorage.removeItem('clothingDescription');
        sessionStorage.removeItem('trickMove');
        window.location.hash = `/play/${roomCode}`;
        return;
      }
      sessionStorage.removeItem('characterSpriteUrl');
      setError('');
      setStep('selfie');
      await loadCharacters();
    } catch {
      setError('Failed to connect to character service');
    } finally {
      setSubmittingCharacter(false);
    }
  };

  const handleSelfieComplete = (selfieDataUrl: string | null) => {
    const normalized = name.trim().slice(0, 24);
    if (!normalized) {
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
    sessionStorage.setItem('playerName', normalized);
    window.location.hash = `/play/${roomCode}`;
  };

  const handleSkipSelfie = () => {
    const normalized = name.trim().slice(0, 24);
    if (!normalized) {
      setError('Enter your name');
      return;
    }
    if (trickMove.trim()) {
      sessionStorage.setItem('trickMove', trickMove.trim());
    }
    sessionStorage.setItem('playerName', normalized);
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
        <div className="flex flex-col gap-4 w-full max-w-sm">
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
            placeholder="NEW CHARACTER NAME"
            value={name}
            onChange={e => setName(e.target.value.slice(0, 24))}
            style={inputStyle}
            maxLength={24}
          />

          <div style={{ border: '2px solid rgba(34,211,238,0.25)', borderRadius: '6px', padding: '10px' }}>
            <div className="flex items-center justify-between" style={{ marginBottom: '8px' }}>
              <p style={{ fontSize: '8px', color: 'rgba(165,225,240,0.75)' }}>OR PICK EXISTING</p>
              <button
                onClick={loadCharacters}
                disabled={loadingCharacters}
                style={{
                  fontFamily: RETRO,
                  fontSize: '7px',
                  padding: '4px 8px',
                  background: 'rgba(34,211,238,0.15)',
                  border: '1px solid rgba(34,211,238,0.4)',
                  borderRadius: '4px',
                  color: '#a5e1f0',
                  cursor: loadingCharacters ? 'wait' : 'pointer',
                }}
              >
                {loadingCharacters ? '...' : 'REFRESH'}
              </button>
            </div>
            <div className="flex flex-col gap-2 max-h-40 overflow-auto">
              {characters.map((character) => (
                <button
                  key={character.name}
                  onClick={() => setName(character.name)}
                  style={{
                    fontFamily: RETRO,
                    fontSize: '8px',
                    textAlign: 'left',
                    padding: '8px',
                    background: name === character.name ? 'rgba(34,211,238,0.18)' : 'rgba(255,255,255,0.03)',
                    border: name === character.name ? '1px solid rgba(34,211,238,0.45)' : '1px solid rgba(255,255,255,0.08)',
                    borderRadius: '4px',
                    color: '#fff',
                    cursor: 'pointer',
                  }}
                >
                  <div>{character.name} {character.spriteUrl ? '• SPRITE SAVED' : ''}</div>
                  <div style={{ fontSize: '7px', color: 'rgba(255,255,255,0.55)', marginTop: '4px' }}>
                    {character.lifetimePoints} pts lifetime | {character.unlockCount} unlocks | {character.runsPlayed} runs
                  </div>
                </button>
              ))}
              {!loadingCharacters && characters.length === 0 && (
                <p style={{ fontSize: '8px', color: 'rgba(255,255,255,0.45)', textAlign: 'center' }}>
                  No saved characters yet
                </p>
              )}
            </div>
          </div>

          {error && <p style={{ fontSize: '8px', color: '#f87171', textAlign: 'center' }}>{error}</p>}

          <button
            onClick={handleSubmitCode}
            disabled={submittingCharacter}
            style={{
              fontFamily: RETRO,
              fontSize: '12px',
              padding: '14px 24px',
              background: '#f59e0b',
              color: '#000',
              border: '3px solid #fbbf24',
              borderRadius: '4px',
              cursor: submittingCharacter ? 'wait' : 'pointer',
              letterSpacing: '2px',
              textShadow: '1px 1px 0 rgba(255,255,255,0.3)',
              opacity: submittingCharacter ? 0.8 : 1,
            }}
          >
            {submittingCharacter ? 'LOADING...' : 'NEXT'}
          </button>
        </div>
      )}

      {step === 'selfie' && (
        <div className="flex flex-col items-center gap-4 w-full max-w-sm">
          <input
            type="text"
            placeholder="CHARACTER NAME"
            value={name}
            onChange={e => setName(e.target.value.slice(0, 24))}
            style={inputStyle}
            maxLength={24}
            autoFocus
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
