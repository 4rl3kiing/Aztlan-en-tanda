export function Stars({ value, size = "text-lg" }: { value: number; size?: string }) {
  const full = Math.round(value);
  return (
    <span className={`${size} leading-none tracking-tight`} role="img" aria-label={`${value} de 5 estrellas`}>
      {[1, 2, 3, 4, 5].map((n) => <span key={n} className={n <= full ? "text-cempa-400" : "text-stone-300"}>★</span>)}
    </span>
  );
}
