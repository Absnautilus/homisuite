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
  // ISO 3166-1 alpha-2, rendered via CountryFlag.tsx -- not a Unicode flag
  // emoji: those render as plain two-letter text with no flag image on
  // Windows and many Linux setups (no bundled color-flag font).
  iso2: string
}

// Italia pinned first (by far the most common case for this app's own
// hotels), the rest ordered alphabetically by Italian name. Shared dial
// codes (e.g. NANP's +1) are listed once under a combined name rather than
// duplicated per country.
export const DIAL_CODES: DialCodeOption[] = [
  { dial: '+39', name: 'Italia', iso2: 'IT' },
  { dial: '+966', name: 'Arabia Saudita', iso2: 'SA' },
  { dial: '+54', name: 'Argentina', iso2: 'AR' },
  { dial: '+61', name: 'Australia', iso2: 'AU' },
  { dial: '+43', name: 'Austria', iso2: 'AT' },
  { dial: '+32', name: 'Belgio', iso2: 'BE' },
  { dial: '+55', name: 'Brasile', iso2: 'BR' },
  { dial: '+359', name: 'Bulgaria', iso2: 'BG' },
  { dial: '+56', name: 'Cile', iso2: 'CL' },
  { dial: '+86', name: 'Cina', iso2: 'CN' },
  { dial: '+357', name: 'Cipro', iso2: 'CY' },
  { dial: '+82', name: 'Corea del Sud', iso2: 'KR' },
  { dial: '+385', name: 'Croazia', iso2: 'HR' },
  { dial: '+45', name: 'Danimarca', iso2: 'DK' },
  { dial: '+20', name: 'Egitto', iso2: 'EG' },
  { dial: '+971', name: 'Emirati Arabi Uniti', iso2: 'AE' },
  { dial: '+372', name: 'Estonia', iso2: 'EE' },
  { dial: '+63', name: 'Filippine', iso2: 'PH' },
  { dial: '+358', name: 'Finlandia', iso2: 'FI' },
  { dial: '+33', name: 'Francia', iso2: 'FR' },
  { dial: '+49', name: 'Germania', iso2: 'DE' },
  { dial: '+81', name: 'Giappone', iso2: 'JP' },
  { dial: '+30', name: 'Grecia', iso2: 'GR' },
  { dial: '+852', name: 'Hong Kong', iso2: 'HK' },
  { dial: '+91', name: 'India', iso2: 'IN' },
  { dial: '+62', name: 'Indonesia', iso2: 'ID' },
  { dial: '+353', name: 'Irlanda', iso2: 'IE' },
  { dial: '+354', name: 'Islanda', iso2: 'IS' },
  { dial: '+972', name: 'Israele', iso2: 'IL' },
  { dial: '+371', name: 'Lettonia', iso2: 'LV' },
  { dial: '+370', name: 'Lituania', iso2: 'LT' },
  { dial: '+352', name: 'Lussemburgo', iso2: 'LU' },
  { dial: '+60', name: 'Malaysia', iso2: 'MY' },
  { dial: '+356', name: 'Malta', iso2: 'MT' },
  { dial: '+212', name: 'Marocco', iso2: 'MA' },
  { dial: '+52', name: 'Messico', iso2: 'MX' },
  { dial: '+47', name: 'Norvegia', iso2: 'NO' },
  { dial: '+64', name: 'Nuova Zelanda', iso2: 'NZ' },
  { dial: '+31', name: 'Paesi Bassi', iso2: 'NL' },
  { dial: '+48', name: 'Polonia', iso2: 'PL' },
  { dial: '+351', name: 'Portogallo', iso2: 'PT' },
  { dial: '+974', name: 'Qatar', iso2: 'QA' },
  { dial: '+44', name: 'Regno Unito', iso2: 'GB' },
  { dial: '+420', name: 'Repubblica Ceca', iso2: 'CZ' },
  { dial: '+40', name: 'Romania', iso2: 'RO' },
  { dial: '+7', name: 'Russia', iso2: 'RU' },
  { dial: '+381', name: 'Serbia', iso2: 'RS' },
  { dial: '+65', name: 'Singapore', iso2: 'SG' },
  { dial: '+421', name: 'Slovacchia', iso2: 'SK' },
  { dial: '+386', name: 'Slovenia', iso2: 'SI' },
  { dial: '+34', name: 'Spagna', iso2: 'ES' },
  { dial: '+1', name: 'Stati Uniti e Canada', iso2: 'US' },
  { dial: '+27', name: 'Sudafrica', iso2: 'ZA' },
  { dial: '+46', name: 'Svezia', iso2: 'SE' },
  { dial: '+41', name: 'Svizzera', iso2: 'CH' },
  { dial: '+66', name: 'Thailandia', iso2: 'TH' },
  { dial: '+90', name: 'Turchia', iso2: 'TR' },
  { dial: '+380', name: 'Ucraina', iso2: 'UA' },
  { dial: '+36', name: 'Ungheria', iso2: 'HU' },
  { dial: '+84', name: 'Vietnam', iso2: 'VN' },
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
