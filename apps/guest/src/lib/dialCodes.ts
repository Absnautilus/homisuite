// Same curated list as apps/web's own modules/transfers/dialCodes.ts --
// deliberately its own copy, not a shared import: the two apps are
// separate Vite builds with their own Select/Input components (this one's
// a Tailwind-based listbox, apps/web's a different custom dropdown), so
// there is no single Select this list could plug into either side without
// coupling the two. See pre-arrival-screen.tsx's own MODULE_LABELS comment
// for the same reasoning applied to that other small, static duplication.
export interface DialCodeOption {
  dial: string
  name: string
}

// Italia pinned first (by far the most common case for this app's own
// hotels), the rest ordered alphabetically by Italian name. Shared dial
// codes (e.g. NANP's +1) are listed once under a combined name rather than
// duplicated per country.
export const DIAL_CODES: DialCodeOption[] = [
  { dial: '+39', name: 'Italia' },
  { dial: '+966', name: 'Arabia Saudita' },
  { dial: '+54', name: 'Argentina' },
  { dial: '+61', name: 'Australia' },
  { dial: '+43', name: 'Austria' },
  { dial: '+32', name: 'Belgio' },
  { dial: '+55', name: 'Brasile' },
  { dial: '+359', name: 'Bulgaria' },
  { dial: '+56', name: 'Cile' },
  { dial: '+86', name: 'Cina' },
  { dial: '+357', name: 'Cipro' },
  { dial: '+82', name: 'Corea del Sud' },
  { dial: '+385', name: 'Croazia' },
  { dial: '+45', name: 'Danimarca' },
  { dial: '+20', name: 'Egitto' },
  { dial: '+971', name: 'Emirati Arabi Uniti' },
  { dial: '+372', name: 'Estonia' },
  { dial: '+63', name: 'Filippine' },
  { dial: '+358', name: 'Finlandia' },
  { dial: '+33', name: 'Francia' },
  { dial: '+49', name: 'Germania' },
  { dial: '+81', name: 'Giappone' },
  { dial: '+30', name: 'Grecia' },
  { dial: '+852', name: 'Hong Kong' },
  { dial: '+91', name: 'India' },
  { dial: '+62', name: 'Indonesia' },
  { dial: '+353', name: 'Irlanda' },
  { dial: '+354', name: 'Islanda' },
  { dial: '+972', name: 'Israele' },
  { dial: '+371', name: 'Lettonia' },
  { dial: '+370', name: 'Lituania' },
  { dial: '+352', name: 'Lussemburgo' },
  { dial: '+60', name: 'Malaysia' },
  { dial: '+356', name: 'Malta' },
  { dial: '+212', name: 'Marocco' },
  { dial: '+52', name: 'Messico' },
  { dial: '+47', name: 'Norvegia' },
  { dial: '+64', name: 'Nuova Zelanda' },
  { dial: '+31', name: 'Paesi Bassi' },
  { dial: '+48', name: 'Polonia' },
  { dial: '+351', name: 'Portogallo' },
  { dial: '+974', name: 'Qatar' },
  { dial: '+44', name: 'Regno Unito' },
  { dial: '+420', name: 'Repubblica Ceca' },
  { dial: '+40', name: 'Romania' },
  { dial: '+7', name: 'Russia' },
  { dial: '+381', name: 'Serbia' },
  { dial: '+65', name: 'Singapore' },
  { dial: '+421', name: 'Slovacchia' },
  { dial: '+386', name: 'Slovenia' },
  { dial: '+34', name: 'Spagna' },
  { dial: '+1', name: 'Stati Uniti e Canada' },
  { dial: '+27', name: 'Sudafrica' },
  { dial: '+46', name: 'Svezia' },
  { dial: '+41', name: 'Svizzera' },
  { dial: '+66', name: 'Thailandia' },
  { dial: '+90', name: 'Turchia' },
  { dial: '+380', name: 'Ucraina' },
  { dial: '+36', name: 'Ungheria' },
  { dial: '+84', name: 'Vietnam' },
]

const BY_DIAL_LENGTH_DESC = [...DIAL_CODES].sort((a, b) => b.dial.length - a.dial.length)

const DEFAULT_DIAL = '+39'

// Splits a freely-typed phone string into a recognized dial code and the
// rest of the number -- falls back to Italia + the untouched value when
// nothing matches, never losing data.
export function splitPhone(value: string | null): { dial: string; rest: string } {
  const trimmed = (value ?? '').trim()
  if (!trimmed) return { dial: DEFAULT_DIAL, rest: '' }
  for (const option of BY_DIAL_LENGTH_DESC) {
    if (trimmed.startsWith(option.dial)) {
      return { dial: option.dial, rest: trimmed.slice(option.dial.length).trim() }
    }
  }
  return { dial: DEFAULT_DIAL, rest: trimmed }
}

export function joinPhone(dial: string, rest: string): string | null {
  const trimmedRest = rest.trim()
  return trimmedRest ? `${dial} ${trimmedRest}` : null
}
