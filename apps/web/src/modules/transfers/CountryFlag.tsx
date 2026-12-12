import type { ComponentType } from 'react'
import {
  IT, SA, AR, AU, AT, BE, BR, BG, CL, CN, CY, KR, HR, DK, EG, AE, EE, PH, FI, FR,
  DE, JP, GR, HK, IN, ID, IE, IS, IL, LV, LT, LU, MY, MT, MA, MX, NO, NZ, NL, PL,
  PT, QA, GB, CZ, RO, RU, RS, SG, SK, SI, ES, US, ZA, SE, CH, TH, TR, UA, HU, VN,
} from 'country-flag-icons/react/3x2'

// Explicit imports (rather than importing the whole set) so only the ~60
// countries dialCodes.ts actually lists end up in the bundle. SVGs, not
// Unicode flag emoji: a flag emoji is two combined Unicode "regional
// indicator" letters, and Windows (by design) and many Linux setups have no
// color-emoji font that draws them as a flag -- they fall back to showing
// the bare letters instead, which is exactly the "IT" "SA" "AR" text a
// Windows user saw in place of flags.
const FLAGS: Record<string, ComponentType<{ title?: string; className?: string }>> = {
  IT, SA, AR, AU, AT, BE, BR, BG, CL, CN, CY, KR, HR, DK, EG, AE, EE, PH, FI, FR,
  DE, JP, GR, HK, IN, ID, IE, IS, IL, LV, LT, LU, MY, MT, MA, MX, NO, NZ, NL, PL,
  PT, QA, GB, CZ, RO, RU, RS, SG, SK, SI, ES, US, ZA, SE, CH, TH, TR, UA, HU, VN,
}

export function CountryFlag({ iso2, title }: { iso2: string; title: string }) {
  const Flag = FLAGS[iso2]
  if (!Flag) return null
  return <Flag title={title} className="country-flag" />
}
