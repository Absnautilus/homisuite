export type ShiftPeriod = 'mattina' | 'pomeriggio' | 'notte'
// 'general' is not a real department -- the UI pins its entries at the top
// of every section instead of grouping them into one of their own (see the
// handover_entries_department_check migration's own comment).
export type HandoverDepartment = 'general' | 'reception' | 'housekeeping' | 'maintenance' | 'porter'
// Incidents are always assigned to one real department -- 'general' has no meaning there
// (the incidents_department_check constraint doesn't allow it either).
export type RealHandoverDepartment = Exclude<HandoverDepartment, 'general'>
export type HandoverEntryType = 'info' | 'task' | 'alert'
export type HandoverPriority = 'bassa' | 'media' | 'alta'
export type HandoverStatus = 'open' | 'acknowledged' | 'resolved'

export interface HandoverEntry {
  id: string
  property_id: string
  author_id: string | null
  author: { full_name: string } | null
  shift_period: ShiftPeriod
  department: HandoverDepartment
  entry_type: HandoverEntryType
  priority: HandoverPriority
  title: string
  body: string | null
  room_number: string | null
  stay_id: string | null
  request_id: string | null
  due_at: string | null
  status: HandoverStatus
  resolved_by: string | null
  resolved_at: string | null
  sort_order: number
  created_at: string
  updated_at: string
}

export interface CreateHandoverEntryInput {
  shift_period: ShiftPeriod
  department: HandoverDepartment
  entry_type: HandoverEntryType
  priority: HandoverPriority
  title: string
  body: string | null
  room_number: string | null
  due_at: string | null
}

export type IncidentCategory = 'camera' | 'servizio' | 'struttura' | 'ospite' | 'altro'
export type IncidentSeverity = 'bassa' | 'media' | 'alta' | 'critica'
export type IncidentStatus = 'registrato' | 'classificato' | 'assegnato' | 'in_carico' | 'risolto' | 'verificato' | 'chiuso'

export const INCIDENT_STATUS_ORDER: IncidentStatus[] = ['registrato', 'classificato', 'assegnato', 'in_carico', 'risolto', 'verificato', 'chiuso']

export interface Incident {
  id: string
  property_id: string
  title: string
  description: string | null
  category: IncidentCategory
  severity: IncidentSeverity
  department: RealHandoverDepartment
  room_number: string | null
  stay_id: string | null
  status: IncidentStatus
  reported_by: string | null
  resolution_note: string | null
  closed_at: string | null
  created_at: string
  updated_at: string
}

export interface CreateIncidentInput {
  title: string
  description: string | null
  category: IncidentCategory
  severity: IncidentSeverity
  department: RealHandoverDepartment
  room_number: string | null
}

export type LostFoundStatus = 'in_custodia' | 'contattato' | 'restituito' | 'smaltito'

export interface LostFoundItem {
  id: string
  property_id: string
  description: string
  room_number: string | null
  found_location: string | null
  found_by: string | null
  found_at: string
  storage_location: string | null
  stay_id: string | null
  guest_contact_note: string | null
  status: LostFoundStatus
  returned_to: string | null
  returned_at: string | null
  returned_by: string | null
  created_at: string
  updated_at: string
}

export interface CreateLostFoundItemInput {
  description: string
  room_number: string | null
  found_location: string | null
  storage_location: string | null
}

export type RoomExceptionType = 'early_check_in' | 'late_check_out' | 'vip' | 'room_change' | 'out_of_service'

export interface RoomBoardRow {
  room_number: string
  zone: string | null
  hk_status: string | null
  hk_priority: string | null
  hk_do_not_disturb: boolean | null
}

export type StayTimelineModule = 'guest_requests' | 'dining' | 'experiences' | 'specials' | 'transfers'

export interface StayTimelineItem {
  module: StayTimelineModule
  item_id: string
  occurred_at: string
  title: string
  status: string
  detail: string | null
}

export interface RoomException {
  id: string
  property_id: string
  room_number: string
  exception_date: string
  exception_type: RoomExceptionType
  note: string | null
  status: 'open' | 'resolved'
  created_by: string | null
  resolved_by: string | null
  resolved_at: string | null
  created_at: string
  updated_at: string
}
