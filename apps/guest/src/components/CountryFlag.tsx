import type { ComponentType } from 'react'
import {
  IT, SA, AR, AU, AT, BE, BR, BG, CL, CN, CY, KR, HR, DK, EG, AE, EE, PH, FI, FR,
  DE, JP, GR, HK, IN, ID, IE, IS, IL, LV, LT, LU, MY, MT, MA, MX, NO, NZ, NL, PL,
  PT, QA, GB, CZ, RO, RU, RS, SG, SK, SI, ES, US, ZA, SE, CH, TH, TR, UA, HU, VN,
} from 'country-flag-icons/react/3x2'

// Same component and same reasoning as apps/web's own CountryFlag.tsx
// (modules/transfers/CountryFlag.tsx) -- SVGs, not Unicode flag emoji, since
// those render as plain "IT"/"SA" text with no image on Windows and many
// Linux setups with no color-emoji font. Kept as its own copy rather than a
// shared import: apps/guest and apps/web don't share a components package,
// same reasoning as this app's own dialCodes.ts header comment.
const FLAGS: Record<string, ComponentType<{ title?: string; className?: string }>> = {
  IT, SA, AR, AU, AT, BE, BR, BG, CL, CN, CY, KR, HR, DK, EG, AE, EE, PH, FI, FR,
  DE, JP, GR, HK, IN, ID, IE, IS, IL, LV, LT, LU, MY, MT, MA, MX, NO, NZ, NL, PL,
  PT, QA, GB, CZ, RO, RU, RS, SG, SK, SI, ES, US, ZA, SE, CH, TH, TR, UA, HU, VN,
}

export function CountryFlag({ iso2, title }: { iso2: string; title: string }) {
  const Flag = FLAGS[iso2]
  if (!Flag) return null
  // Tailwind utilities instead of a named class -- apps/guest has no global
  // stylesheet of custom classes the way apps/web's shell-completion.css does.
  return <Flag title={title} className="h-3 w-[18px] shrink-0 rounded-[2px] align-middle" />
}
