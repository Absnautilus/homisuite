import { BellRing, BookOpenText, Boxes, CalendarDays, CarFront, Compass, ConciergeBell, Gift, Handshake, Home, Hotel, Mail, MessageCircle, Plug, Settings, Users, UtensilsCrossed } from 'lucide-react'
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
  // Platform-level "Informazioni": the same hotel-facts content Smart
  // Inbox's own AI pipeline already reads, now reachable on its own gated
  // on platform.knowledge.view/manage -- not a module, every authorized
  // staff member can read/edit it regardless of which modules are active.
  { label: 'Informazioni', path: '/informazioni', icon: BookOpenText, kind: 'platform' },
  // Platform-level "Integrazioni": the Core-native PMS settings page
  // (docs/architecture/hotel-core-pms-ownership.md) gated on
  // core.property.manage, same bucket as Informazioni -- not a module.
  // Struttura e Team's own "Integrazione PMS" tab now just links here
  // (see CorePmsPage.tsx) instead of hosting the form itself.
  { label: 'Integrazioni', path: '/integrazioni', icon: Plug, kind: 'platform' },
  // Team/Camere/Soggiorni are reached through this one sidebar entry and
  // its own tab bar (see HotelCorePages' useStructureNav) -- not three
  // separate sidebar entries.
  { label: 'Struttura e Team', path: '/team', icon: Users, kind: 'platform' },
  // Same reasoning: one sidebar entry for partner management across every
  // module that has its own partner/commission concept (Transfer today;
  // Dining/Esperienze follow the same shape in a later pass), instead of
  // duplicating "Account partner" inside each module's own settings.
  { label: 'Partner', path: '/partner', icon: Handshake, kind: 'platform' },
  { label: 'Impostazioni', path: '/settings', icon: Settings, kind: 'platform' },
]
