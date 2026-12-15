export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="41 14 106 126" fill="none" xmlns="http://www.w3.org/2000/svg" className={className} aria-hidden="true">
      <path fill="currentColor" d="M41 14H75V61C88 53 102 52 114 57C134 64 147 82 147 100V110H107V77.68C85.009 81.48 69 100.739 69 124V140H41Z"/>
      <path fill="#d9b3f2" d="M107 78C124 74 142 84 147 100V140H107Z"/>
    </svg>
  )
}

export function Logo({ className, textClassName }: { className?: string; textClassName?: string }) {
  return (
    <span className={`inline-flex items-center gap-2 text-accent ${className ?? ''}`}>
      <LogoMark className="h-6 w-6" />
      <span className={textClassName ?? 'font-head font-extrabold text-foreground'}>Homisuite</span>
    </span>
  )
}
