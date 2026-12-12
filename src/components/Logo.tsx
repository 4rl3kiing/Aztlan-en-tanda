export function LogoMark({ size = 32 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <rect width="64" height="64" rx="16" fill="#0a553c" />
      <g fill="none" strokeWidth="7" strokeLinecap="round">
        <path d="M32 12a20 20 0 0 1 17.3 10" stroke="#f5b52e" />
        <path d="M52 32a20 20 0 0 1-10 17.3M32 52a20 20 0 0 1-17.3-10M12 32a20 20 0 0 1 10-17.3" stroke="#d2efe0" />
      </g>
      <circle cx="32" cy="32" r="6" fill="#f5b52e" />
    </svg>
  );
}
export function Logo() {
  return (
    <span className="inline-flex items-center gap-2">
      <LogoMark />
      <span className="text-lg font-bold tracking-tight text-jade-900">Aztlan <span className="text-cempa-500">en Tanda</span></span>
    </span>
  );
}
