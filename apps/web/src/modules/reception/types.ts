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
