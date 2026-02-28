interface Props {
  results: Record<string, { name: string; strokes: number; total: number }>;
  holeNumber: number;
}

export default function ResultsOverlay({ results, holeNumber }: Props) {
  const sorted = Object.entries(results).sort((a, b) => a[1].strokes - b[1].strokes);

  return (
    <div className="absolute inset-0 bg-black/70 flex items-center justify-center">
      <div className="bg-white/10 backdrop-blur rounded-2xl p-8 max-w-md w-full mx-4">
        <h2 className="text-2xl font-bold text-amber-400 text-center mb-6">Hole {holeNumber} Complete</h2>
        <div className="flex flex-col gap-3">
          {sorted.map(([id, data], i) => (
            <div key={id} className="flex items-center justify-between bg-white/5 rounded-lg px-4 py-3">
              <div className="flex items-center gap-3">
                <span className="text-amber-400 font-bold w-8">{i === 0 ? '1st' : i === 1 ? '2nd' : i === 2 ? '3rd' : `${i + 1}th`}</span>
                <span className="text-white">{data.name}</span>
              </div>
              <div className="text-right">
                <span className="text-white font-bold">{data.strokes}</span>
                <span className="text-white/50 ml-2 text-sm">({data.total} total)</span>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
