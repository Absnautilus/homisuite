import { BellRing, Boxes, CalendarDays, CarFront, Compass, ConciergeBell, Gift, Home, Hotel, Mail, MessageCircle, Settings, Users, UtensilsCrossed } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'

export type ShellNavItem = {
  label: string
  path: string
  icon: LucideIcon
  kind: 'platform' | 'module'
}

export const shellNavigation: ShellNavItem[] = [
  { label: 'Home', path: '/', icon: Home, kind: 'platform' },
  // Hotel-wide, not gated by any module entitlement (kind: 'platform' --
  // same bucket as Team/Impostazioni) -- the whole point is reaching every
  // staff member, not just those with a given module active. Rendered
  // right after Home instead of inside the generic "Piattaforma" list
  // further down (see ShellLayout.tsx).
  { label: 'Messaggi', path: '/messaggi', icon: MessageCircle, kind: 'platform' },
  // Front Office Operations Hub -- first among the operational modules
  // since it's where a shift starts (Today/consegne), aggregating what the
  // other modules produce rather than duplicating their own entities.
  { label: 'Reception', path: '/reception', icon: BellRing, kind: 'module' },
  { label: 'Room Request', path: '/housekeeping', icon: ConciergeBell, kind: 'module' },
  { label: 'Housekeeping', path: '/housekeeping-ops', icon: Hotel, kind: 'module' },
  { label: 'Ristorazione', path: '/dining', icon: UtensilsCrossed, kind: 'module' },
  { label: 'Esperienze', path: '/experiences', icon: Compass, kind: 'module' },
  { label: 'Specials', path: '/specials', icon: Gift, kind: 'module' },
  { label: 'Turni', path: '/turni', icon: CalendarDays, kind: 'module' },
  { label: 'Transfer', path: '/transfer', icon: CarFront, kind: 'module' },
  { label: 'Smart Inbox', path: '/smart-inbox', icon: Mail, kind: 'module' },
  { label: 'Moduli', path: '/modules', icon: Boxes, kind: 'platform' },
  // Team/Informazioni/Camere/Soggiorni are reached through this one sidebar entry and
  // its own tab bar (see HotelCorePages' useStructureNav) -- not
  // separate sidebar entries.
  { label: 'Struttura e Team', path: '/team', icon: Users, kind: 'platform' },
  // Partner (/partner) and Integrazioni (/integrazioni) are no longer
  // separate sidebar entries -- both routes still exist and still render
  // PartnerPage/IntegrationsPage directly, but they're now reached as tabs
  // inside Impostazioni (see SettingsPage.tsx) instead of their own
  // top-level entries, the same "one sidebar entry, several internal tabs"
  // shape Struttura e Team already uses.
  { label: 'Impostazioni', path: '/settings', icon: Settings, kind: 'platform' },
]

// Pages that belong to "Struttura e Team" without sharing its /team path.
export function isStructurePath(pathname: string): boolean {
  return ['/team', '/informazioni', '/settings/rooms', '/settings/stays'].some((path) => pathname === path || pathname.startsWith(`${path}/`))
}
