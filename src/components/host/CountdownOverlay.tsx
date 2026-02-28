interface Props {
  countdown: number;
}

export default function CountdownOverlay({ countdown }: Props) {
  if (countdown <= 0) return null;

  return (
    <div className="absolute top-6 left-1/2 -translate-x-1/2">
      <div className="bg-red-600/90 text-white font-bold text-2xl px-6 py-3 rounded-xl flex items-center gap-3">
        <span className="animate-pulse">Hurry!</span>
        <span className="text-4xl tabular-nums">{countdown}</span>
      </div>
    </div>
  );
}
