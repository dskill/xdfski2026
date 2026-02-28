interface Props {
  standings: { id: string; name: string; color: string; total: number; scores: number[] }[];
  onRestart: () => void;
}

function placeLabel(i: number): string {
  if (i === 0) return '1st';
  if (i === 1) return '2nd';
  if (i === 2) return '3rd';
  return `${i + 1}th`;
}

const PLACE_EMOJI = ['🥇', '🥈', '🥉'];

export default function ScoreboardOverlay({ standings, onRestart }: Props) {
  return (
    <div className="absolute inset-0 bg-black/85 flex items-center justify-center">
      <div className="bg-white/10 backdrop-blur rounded-2xl p-8 max-w-lg w-full mx-4">
        <h2 className="text-4xl font-bold text-cyan-400 text-center mb-2">Race Over!</h2>
        <p className="text-cyan-200/60 text-center mb-8">Final Standings</p>

        <div className="flex flex-col gap-3 mb-8">
          {standings.map((p, i) => (
            <div
              key={p.id}
              className={`flex items-center justify-between rounded-xl px-5 py-4 ${
                i === 0 ? 'bg-cyan-500/30 border border-cyan-500/50' : 'bg-white/5'
              }`}
            >
              <div className="flex items-center gap-4">
                <span className="text-3xl">
                  {PLACE_EMOJI[i] || placeLabel(i)}
                </span>
                <div>
                  <p className="font-bold text-lg" style={{ color: p.color }}>{p.name}</p>
                  <p className="text-white/40 text-sm">{placeLabel(i)} place</p>
                </div>
              </div>
              <span className="text-3xl font-bold text-white">{Math.floor(p.total)} pts</span>
            </div>
          ))}
        </div>

        <button
          onClick={onRestart}
          className="w-full bg-cyan-500 hover:bg-cyan-400 text-black font-bold py-4 rounded-xl text-xl transition-colors"
        >
          Play Again
        </button>
      </div>
    </div>
  );
}
