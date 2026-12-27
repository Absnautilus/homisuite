import { ArrowUpCircle, BadgeCheck, Bed, BroomSparkles, CheckCircle2, Clock, PlayCircle, Sparkles, type LucideIcon } from 'lucide-react'
import type { MaintenanceTicketStatus, RequestStatus, RoomTaskStatus } from '@/lib/types'

// Deliberately NOT the same mapping apps/web's hk-pill uses for this exact
// enum (to_clean=amber, in_progress=accent-purple, cleaned=green,
// inspected=slate) -- for this app, red/amber/blue/green reads faster at a
// glance for someone scanning a room list on their phone between tasks than
// the admin dashboard's more muted convention. Same underlying design-
// standard-v2 tokens either way (staff-theme.css), just assigned to stages
// in the order the mockup settled on, with the user's explicit sign-off.
// in_progress moved from 'wait' (amber) to 'accent' (the app's own purple,
// already the color of the "Prendi in carico"/"Segna come pulita" action
// buttons that drive this same transition) per that sign-off.
export type Tone = 'bad' | 'wait' | 'prog' | 'ok' | 'accent'

const ROOM_STATUS_TONE: Record<RoomTaskStatus, Tone> = {
  to_clean: 'bad',
  in_progress: 'accent',
  cleaned: 'prog',
  inspected: 'ok',
}

const TICKET_STATUS_TONE: Record<MaintenanceTicketStatus, Tone> = {
  segnalato: 'bad',
  in_corso: 'wait',
  scalato: 'bad',
  risolto: 'ok',
}

// 'cancelled' guest_requests rows are never shown in the queue (the app only
// reads requested/in_progress/completed), but the map must stay exhaustive.
const REQUEST_STATUS_TONE: Record<RequestStatus, Tone> = {
  requested: 'bad',
  in_progress: 'wait',
  completed: 'ok',
  cancelled: 'ok',
}

export function roomStatusTone(status: RoomTaskStatus): Tone {
  return ROOM_STATUS_TONE[status]
}

export function ticketStatusTone(status: MaintenanceTicketStatus): Tone {
  return TICKET_STATUS_TONE[status]
}

// Room task pill: literal pictograms (lucide-react v1 added BroomSparkles,
// matching the hospitality reference image the user asked for; Bed and
// Sparkles are its existing general icons used as literally as Lucide gets
// for "room not yet serviced" and "sparkling clean"). Ticket pill keeps the
// prior generic language (clock/play/check), plus an up-arrow for
// "escalated" (same icon as the escalate button itself), which stays
// distinct even though its tone is 'bad' same as 'segnalato' -- it's
// blocked, not simply unstarted.
const ROOM_STATUS_ICON: Record<RoomTaskStatus, LucideIcon> = {
  to_clean: Bed,
  in_progress: BroomSparkles,
  cleaned: Sparkles,
  inspected: BadgeCheck,
}

const TICKET_STATUS_ICON: Record<MaintenanceTicketStatus, LucideIcon> = {
  segnalato: Clock,
  in_corso: PlayCircle,
  scalato: ArrowUpCircle,
  risolto: CheckCircle2,
}

export function roomStatusIcon(status: RoomTaskStatus): LucideIcon {
  return ROOM_STATUS_ICON[status]
}

export function ticketStatusIcon(status: MaintenanceTicketStatus): LucideIcon {
  return TICKET_STATUS_ICON[status]
}

export function requestStatusTone(status: RequestStatus): Tone {
  return REQUEST_STATUS_TONE[status]
}

// Spelled out as literal class strings, not `bg-${tone}-bg` template
// interpolation: Tailwind's build-time scanner only picks up class names it
// can see as literal tokens in the source, so a computed string here would
// silently produce no CSS at all.
const TONE_CLASSES: Record<Tone, { bg: string; ink: string; dot: string }> = {
  bad: { bg: 'bg-bad-bg', ink: 'text-bad-ink', dot: 'bg-bad-ink' },
  wait: { bg: 'bg-wait-bg', ink: 'text-wait-ink', dot: 'bg-wait-ink' },
  prog: { bg: 'bg-prog-bg', ink: 'text-prog-ink', dot: 'bg-prog-ink' },
  ok: { bg: 'bg-ok-bg', ink: 'text-ok-ink', dot: 'bg-ok-ink' },
  accent: { bg: 'bg-accent-soft', ink: 'text-accent', dot: 'bg-accent' },
}

export function toneClasses(tone: Tone): { bg: string; ink: string; dot: string } {
  return TONE_CLASSES[tone]
}
