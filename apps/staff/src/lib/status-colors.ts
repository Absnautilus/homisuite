import { ArrowUpCircle, BadgeCheck, CheckCircle2, Clock, PlayCircle, type LucideIcon } from 'lucide-react'
import type { MaintenanceTicketStatus, RequestStatus, RoomTaskStatus } from '@/lib/types'

// Deliberately NOT the same mapping apps/web's hk-pill uses for this exact
// enum (to_clean=amber, in_progress=accent-purple, cleaned=green,
// inspected=slate) -- for this app, red/amber/blue/green reads faster at a
// glance for someone scanning a room list on their phone between tasks than
// the admin dashboard's more muted convention. Same underlying design-
// standard-v2 tokens either way (staff-theme.css), just assigned to stages
// in the order the mockup settled on, with the user's explicit sign-off.
type Tone = 'bad' | 'wait' | 'prog' | 'ok'

const ROOM_STATUS_TONE: Record<RoomTaskStatus, Tone> = {
  to_clean: 'bad',
  in_progress: 'wait',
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

// One icon language across both status pills: a clock for "not started
// yet", a filled play for "someone's on it", a checkmark for "done". Room
// tasks add a badge-check for the supervisor-only "inspected" step;
// tickets add an up-arrow for "escalated" (same icon as the escalate
// button itself), which stays distinct even though its tone is 'bad' same
// as 'segnalato' -- it's blocked, not simply unstarted.
const ROOM_STATUS_ICON: Record<RoomTaskStatus, LucideIcon> = {
  to_clean: Clock,
  in_progress: PlayCircle,
  cleaned: CheckCircle2,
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
}

export function toneClasses(tone: Tone): { bg: string; ink: string; dot: string } {
  return TONE_CLASSES[tone]
}
