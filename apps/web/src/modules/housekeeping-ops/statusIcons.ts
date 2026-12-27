import { ArrowUpCircle, BadgeCheck, Bed, BroomSparkles, CheckCircle2, Clock, PlayCircle, Sparkles, type LucideIcon } from 'lucide-react'
import type { MaintenanceTicketStatus, RoomTaskStatus } from './types'

// Room task pill: literal pictograms (lucide-react v1 added BroomSparkles,
// matching the hospitality reference image the user asked for; Bed and
// Sparkles are its existing general icons used as literally as Lucide
// gets for "room not yet serviced" and "sparkling clean"). Kept in its own
// module since this app has no shared status-colors file -- both
// PuliziaCameraOggiTab and ManutenzioneTab's hk-pill status badges use it.
export const ROOM_TASK_STATUS_ICON: Record<RoomTaskStatus, LucideIcon> = {
  to_clean: Bed,
  in_progress: BroomSparkles,
  cleaned: Sparkles,
  inspected: BadgeCheck,
}

export const MAINTENANCE_STATUS_ICON: Record<MaintenanceTicketStatus, LucideIcon> = {
  segnalato: Clock,
  in_corso: PlayCircle,
  scalato: ArrowUpCircle,
  risolto: CheckCircle2,
}
