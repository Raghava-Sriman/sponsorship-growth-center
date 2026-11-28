// SponsorOS mark: three stacked layers in burnt orange, wordmark "Sponsor" + "OS".
export function LogoMark({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" role="img" aria-label="SponsorOS logo" className="shrink-0">
      <rect width="64" height="64" rx="14" fill="#1a1411" />
      <path d="M32 10 54 21 32 32 10 21Z" fill="#B4481B" />
      <path d="M10 31 32 42 54 31" fill="none" stroke="#B4481B" strokeWidth="5" strokeLinejoin="round" strokeLinecap="round" opacity=".8" />
      <path d="M10 41 32 52 54 41" fill="none" stroke="#B4481B" strokeWidth="5" strokeLinejoin="round" strokeLinecap="round" opacity=".55" />
    </svg>
  );
}
export function Wordmark({ className = '' }: { className?: string }) {
  return <span className={`font-semibold tracking-tight ${className}`}><span className="text-ink">Sponsor</span><span style={{ color: '#B4481B' }}>OS</span></span>;
}
