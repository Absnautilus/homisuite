export type ShiftPeriod = 'mattina' | 'pomeriggio' | 'notte'
export type HandoverDepartment = 'reception' | 'housekeeping' | 'maintenance' | 'porter'
export type HandoverEntryType = 'info' | 'task' | 'alert'
export type HandoverPriority = 'bassa' | 'media' | 'alta'
export type HandoverStatus = 'open' | 'acknowledged' | 'resolved'

export interface HandoverEntry {
  id: string
  property_id: string
  author_id: string | null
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
