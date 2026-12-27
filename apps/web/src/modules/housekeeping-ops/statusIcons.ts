import { ArrowUpCircle, BadgeCheck, CheckCircle2, Clock, PlayCircle, type LucideIcon } from 'lucide-react'
import type { MaintenanceTicketStatus, RoomTaskStatus } from './types'

// Same icon language as apps/staff/src/lib/status-colors.ts (clock = not
// started, filled play = in progress, checkmark = done), kept in its own
// module since this app has no shared status-colors file -- both
// PuliziaCameraOggiTab and ManutenzioneTab's hk-pill status badges use it.
export const ROOM_TASK_STATUS_ICON: Record<RoomTaskStatus, LucideIcon> = {
  to_clean: Clock,
  in_progress: PlayCircle,
  cleaned: CheckCircle2,
  inspected: BadgeCheck,
}

export const MAINTENANCE_STATUS_ICON: Record<MaintenanceTicketStatus, LucideIcon> = {
  segnalato: Clock,
  in_corso: PlayCircle,
  scalato: ArrowUpCircle,
  risolto: CheckCircle2,
}
