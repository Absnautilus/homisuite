// Mirrors apps/web/src/modules/housekeeping-ops/types.ts exactly (same
// tables, same enums) -- duplicated rather than imported because apps/staff
// and apps/web are separate workspace packages with no shared housekeeping
// module (see check:boundaries in the root package.json).

export type RoomTaskStatus = 'to_clean' | 'in_progress' | 'cleaned' | 'inspected'
export type RoomTaskPriority = 'bassa' | 'media' | 'alta'
export type HousekeepingDepartment = 'housekeeping' | 'reception' | 'maintenance'
// The full set staff_my_context()'s `departments` array can report -- wider
// than HousekeepingDepartment because a person can now also belong to
// 'porter' (and, going forward, a hotel-defined reparto with no legacy key
// at all, which never appears here since this array only carries the
// legacy-tagged ones). See reparti/mansioni migration (20261228100000).
export type StaffDepartment = HousekeepingDepartment | 'porter'

export interface RoomTask {
  id: string
  property_id: string
  room_number: string
  task_date: string
  status: RoomTaskStatus
  priority: RoomTaskPriority
  do_not_disturb: boolean
  clean_window_start: string | null
  clean_window_end: string | null
  assigned_staff_id: string | null
  checklist_template_id: string | null
  checked_item_ids: string[]
  started_at: string | null
  completed_at: string | null
  inspected_at: string | null
  inspected_by: string | null
  note: string
  created_at: string
  updated_at: string
}

export interface ChecklistItem {
  id: string
  property_id: string
  template_id: string
  label: string
  sort_order: number
  // Stayover rooms only: due when the stay's current night (StayBadgeInfo.
  // night, staff-api.ts) is a multiple of this. 1 = every day. A departure
  // room shows every item regardless -- full clean.
  recurrence_every_days: number
}

export type MaintenanceTicketPriority = 'bassa' | 'media' | 'urgente'
export type MaintenanceTicketStatus = 'segnalato' | 'in_corso' | 'scalato' | 'risolto'
export type MaintenanceTicketEscalationReason = 'azienda_esterna' | 'componentistica'

export interface MaintenanceTicket {
  id: string
  property_id: string
  room_number: string | null
  area: string | null
  title: string
  priority: MaintenanceTicketPriority
  status: MaintenanceTicketStatus
  assigned_staff_id: string | null
  origin_room_task_id: string | null
  escalation_reason: MaintenanceTicketEscalationReason | null
  escalation_detail: string | null
  escalation_next_step: string | null
  note: string
  resolved_at: string | null
  created_at: string
  updated_at: string
}

export type AttachmentEntityType = 'supplier_order' | 'maintenance_ticket' | 'room_task'

export interface Attachment {
  id: string
  property_id: string
  entity_type: AttachmentEntityType
  entity_id: string
  storage_path: string
  file_name: string
  content_type: string
  size_bytes: number
  created_at: string
  created_by: string | null
}

export interface StaffProfile {
  id: string
  authUserId: string
  hotel_id: string
  name: string
  role: 'admin' | 'operatore'
  department: HousekeepingDepartment | null
  // Every reparto this person belongs to (multi-department membership) --
  // prefer this over `department` for any visibility check; `department`
  // stays only for display/back-compat. Always includes `department`'s own
  // value when set.
  departments: StaffDepartment[]
}

// A real, hotel-configurable reparto (see the web app's own
// housekeeping-ops/types.ts Department -- duplicated here for the same
// workspace-boundary reason as everything else in this file).
export interface Department {
  id: string
  name: string
  legacy_key: StaffDepartment | null
}

export interface DirectMessage {
  id: string
  sender_id: string
  recipient_id: string
  body: string
  created_at: string
  read_at: string | null
}

export interface DirectMessageCandidate {
  person_id: string
  name: string
  kind: 'core' | 'pin'
}

export interface DirectMessageConversation {
  other_person_id: string
  last_body: string
  last_created_at: string
  last_sender_id: string
  unread_count: number
}

// guest_requests' own Department is wider than HousekeepingDepartment
// above (it also has 'porter', routed by job title rather than this
// column -- see request-queue.tsx's own comment in modules/housekeeping),
// but this app never needs to read or set it: RLS already scopes which
// rows a given operatore's session can see.
export type RequestStatus = 'requested' | 'in_progress' | 'completed' | 'cancelled'

export interface GuestRequest {
  id: string
  room_number: string
  quantity: number | null
  note: string | null
  urgent: boolean
  status: RequestStatus
  created_at: string
  accepted_at: string | null
  completed_at: string | null
  rejected_by: string | null
  request_type_name: string
  request_type_name_i18n: Record<string, string> | null
}

export interface StaffProperty {
  id: string
  name: string
}
