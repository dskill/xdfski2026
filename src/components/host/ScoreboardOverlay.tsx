const RETRO = "'Press Start 2P', monospace";

interface Props {
  standings: { id: string; name: string; color: string; total: number; scores: number[] }[];
  onRestart: () => void;
}

function placeLabel(i: number): string {
  if (i === 0) return '1ST';
  if (i === 1) return '2ND';
  if (i === 2) return '3RD';
  return `${i + 1}TH`;
}

const PLACE_COLORS = ['#FFD700', '#C0C0C0', '#CD7F32'];

export default function ScoreboardOverlay({ standings, onRestart }: Props) {
  return (
    <div className="absolute inset-0 bg-black/90 flex items-center justify-center" style={{ fontFamily: RETRO }}>
      <div style={{
        background: 'rgba(255,255,255,0.05)',
        border: '3px solid rgba(255,255,255,0.15)',
        borderRadius: '4px',
        padding: '32px',
        maxWidth: '520px',
        width: '100%',
        margin: '0 16px',
      }}>
        <h2 style={{
          fontSize: '22px',
          color: '#22d3ee',
          textAlign: 'center',
          marginBottom: '4px',
          textShadow: '2px 2px 0 #0e7490',
        }}>
          RACE OVER
        </h2>
        <p style={{ fontSize: '8px', color: 'rgba(165,225,240,0.5)', textAlign: 'center', marginBottom: '24px', letterSpacing: '2px' }}>
          FINAL STANDINGS
        </p>

        <div className="flex flex-col gap-2" style={{ marginBottom: '24px' }}>
          {standings.map((p, i) => (
            <div
              key={p.id}
              className="flex items-center justify-between"
              style={{
                padding: '12px 16px',
                background: i === 0 ? 'rgba(34,211,238,0.1)' : 'rgba(255,255,255,0.03)',
                border: i === 0 ? '2px solid rgba(34,211,238,0.3)' : '2px solid rgba(255,255,255,0.08)',
                borderRadius: '4px',
              }}
            >
              <div className="flex items-center gap-3">
                <span style={{
                  fontSize: '12px',
                  color: PLACE_COLORS[i] || 'rgba(255,255,255,0.4)',
                  minWidth: '40px',
                }}>
                  {placeLabel(i)}
                </span>
                <span style={{ fontSize: '11px', color: p.color }}>
                  {p.name}
                </span>
              </div>
              <span style={{ fontSize: '14px', color: '#fff' }}>
                {Math.floor(p.total)}
              </span>
            </div>
          ))}
        </div>

        <button
          onClick={onRestart}
          style={{
            fontFamily: RETRO,
            fontSize: '12px',
            width: '100%',
            padding: '14px',
            background: '#06b6d4',
            color: '#000',
            border: '3px solid #22d3ee',
            borderRadius: '4px',
            cursor: 'pointer',
            textShadow: '1px 1px 0 rgba(255,255,255,0.3)',
            letterSpacing: '2px',
            transition: 'all 150ms',
          }}
        >
          PLAY AGAIN
        </button>
      </div>
    </div>
  );
}
