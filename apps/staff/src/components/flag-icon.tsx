import type { Locale } from '@/lib/i18n/locales'

// Hand-drawn flags instead of emoji: flag emoji render as plain two-letter
// codes on some platforms (notably Windows). Copied from apps/guest's own
// flag-icon.tsx, trimmed to the three locales this app supports.
function ItalyFlag() {
  return (
    <svg viewBox="0 0 3 2" preserveAspectRatio="xMidYMid slice" className="h-full w-full">
      <rect width="1" height="2" x="0" fill="#009246" />
      <rect width="1" height="2" x="1" fill="#fff" />
      <rect width="1" height="2" x="2" fill="#ce2b37" />
    </svg>
  )
}

function FranceFlag() {
  return (
    <svg viewBox="0 0 3 2" preserveAspectRatio="xMidYMid slice" className="h-full w-full">
      <rect width="1" height="2" x="0" fill="#0055a4" />
      <rect width="1" height="2" x="1" fill="#fff" />
      <rect width="1" height="2" x="2" fill="#ef4135" />
    </svg>
  )
}

function UkFlag() {
  return (
    <svg viewBox="0 0 60 40" preserveAspectRatio="xMidYMid slice" className="h-full w-full">
      <rect width="60" height="40" fill="#012169" />
      <line x1="0" y1="0" x2="60" y2="40" stroke="#fff" strokeWidth="10" />
      <line x1="60" y1="0" x2="0" y2="40" stroke="#fff" strokeWidth="10" />
      <line x1="0" y1="0" x2="60" y2="40" stroke="#c8102e" strokeWidth="4" />
      <line x1="60" y1="0" x2="0" y2="40" stroke="#c8102e" strokeWidth="4" />
      <rect x="0" y="13" width="60" height="14" fill="#fff" />
      <rect x="23" y="0" width="14" height="40" fill="#fff" />
      <rect x="0" y="17" width="60" height="6" fill="#c8102e" />
      <rect x="27" y="0" width="6" height="40" fill="#c8102e" />
    </svg>
  )
}

const FLAGS: Record<Locale, () => React.JSX.Element> = {
  it: ItalyFlag,
  en: UkFlag,
  fr: FranceFlag,
}

export function FlagIcon({ code, className }: { code: Locale; className?: string }) {
  const Flag = FLAGS[code]
  return (
    <span className={className ? `inline-block overflow-hidden rounded-full ${className}` : 'inline-block overflow-hidden rounded-full'}>
      <Flag />
    </span>
  )
}
