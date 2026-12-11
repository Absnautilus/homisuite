export interface DialCodeOption {
  dial: string
  name: string
  flag: string
}

// Curated to the nationalities a hotel actually sees most often, not the
// full ISO-3166 list -- Select (components/Select.tsx) has no type-ahead
// search, so a ~200-entry alphabetic list would be all keyboard/scroll with
// no way to jump to a letter. Italia is pinned first (by far the most
// common case for this app's own hotel), the rest ordered alphabetically by
// Italian name. Shared dial codes (e.g. NANP's +1) are listed once under a
// combined name rather than duplicated per country.
export const DIAL_CODES: DialCodeOption[] = [
  { dial: '+39', name: 'Italia', flag: '🇮🇹' },
  { dial: '+966', name: 'Arabia Saudita', flag: '🇸🇦' },
  { dial: '+54', name: 'Argentina', flag: '🇦🇷' },
  { dial: '+61', name: 'Australia', flag: '🇦🇺' },
  { dial: '+43', name: 'Austria', flag: '🇦🇹' },
  { dial: '+32', name: 'Belgio', flag: '🇧🇪' },
  { dial: '+55', name: 'Brasile', flag: '🇧🇷' },
  { dial: '+359', name: 'Bulgaria', flag: '🇧🇬' },
  { dial: '+56', name: 'Cile', flag: '🇨🇱' },
  { dial: '+86', name: 'Cina', flag: '🇨🇳' },
  { dial: '+357', name: 'Cipro', flag: '🇨🇾' },
  { dial: '+82', name: 'Corea del Sud', flag: '🇰🇷' },
  { dial: '+385', name: 'Croazia', flag: '🇭🇷' },
  { dial: '+45', name: 'Danimarca', flag: '🇩🇰' },
  { dial: '+20', name: 'Egitto', flag: '🇪🇬' },
  { dial: '+971', name: 'Emirati Arabi Uniti', flag: '🇦🇪' },
  { dial: '+372', name: 'Estonia', flag: '🇪🇪' },
  { dial: '+63', name: 'Filippine', flag: '🇵🇭' },
  { dial: '+358', name: 'Finlandia', flag: '🇫🇮' },
  { dial: '+33', name: 'Francia', flag: '🇫🇷' },
  { dial: '+49', name: 'Germania', flag: '🇩🇪' },
  { dial: '+81', name: 'Giappone', flag: '🇯🇵' },
  { dial: '+30', name: 'Grecia', flag: '🇬🇷' },
  { dial: '+852', name: 'Hong Kong', flag: '🇭🇰' },
  { dial: '+91', name: 'India', flag: '🇮🇳' },
  { dial: '+62', name: 'Indonesia', flag: '🇮🇩' },
  { dial: '+353', name: 'Irlanda', flag: '🇮🇪' },
  { dial: '+354', name: 'Islanda', flag: '🇮🇸' },
  { dial: '+972', name: 'Israele', flag: '🇮🇱' },
  { dial: '+371', name: 'Lettonia', flag: '🇱🇻' },
  { dial: '+370', name: 'Lituania', flag: '🇱🇹' },
  { dial: '+352', name: 'Lussemburgo', flag: '🇱🇺' },
  { dial: '+60', name: 'Malaysia', flag: '🇲🇾' },
  { dial: '+356', name: 'Malta', flag: '🇲🇹' },
  { dial: '+212', name: 'Marocco', flag: '🇲🇦' },
  { dial: '+52', name: 'Messico', flag: '🇲🇽' },
  { dial: '+47', name: 'Norvegia', flag: '🇳🇴' },
  { dial: '+64', name: 'Nuova Zelanda', flag: '🇳🇿' },
  { dial: '+31', name: 'Paesi Bassi', flag: '🇳🇱' },
  { dial: '+48', name: 'Polonia', flag: '🇵🇱' },
  { dial: '+351', name: 'Portogallo', flag: '🇵🇹' },
  { dial: '+974', name: 'Qatar', flag: '🇶🇦' },
  { dial: '+44', name: 'Regno Unito', flag: '🇬🇧' },
  { dial: '+420', name: 'Repubblica Ceca', flag: '🇨🇿' },
  { dial: '+40', name: 'Romania', flag: '🇷🇴' },
  { dial: '+7', name: 'Russia', flag: '🇷🇺' },
  { dial: '+381', name: 'Serbia', flag: '🇷🇸' },
  { dial: '+65', name: 'Singapore', flag: '🇸🇬' },
  { dial: '+421', name: 'Slovacchia', flag: '🇸🇰' },
  { dial: '+386', name: 'Slovenia', flag: '🇸🇮' },
  { dial: '+34', name: 'Spagna', flag: '🇪🇸' },
  { dial: '+1', name: 'Stati Uniti e Canada', flag: '🇺🇸' },
  { dial: '+27', name: 'Sudafrica', flag: '🇿🇦' },
  { dial: '+46', name: 'Svezia', flag: '🇸🇪' },
  { dial: '+41', name: 'Svizzera', flag: '🇨🇭' },
  { dial: '+66', name: 'Thailandia', flag: '🇹🇭' },
  { dial: '+90', name: 'Turchia', flag: '🇹🇷' },
  { dial: '+380', name: 'Ucraina', flag: '🇺🇦' },
  { dial: '+36', name: 'Ungheria', flag: '🇭🇺' },
  { dial: '+84', name: 'Vietnam', flag: '🇻🇳' },
]

const BY_DIAL_LENGTH_DESC = [...DIAL_CODES].sort((a, b) => b.dial.length - a.dial.length)

const DEFAULT_DIAL = '+39'

// Splits a freely-typed phone string (however it was entered, including
// ones predating this dropdown) into a recognized dial code and the rest of
// the number. Falls back to Italia + the untouched original value when
// nothing in DIAL_CODES matches -- never loses data, worst case the split
// just isn't exact.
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
