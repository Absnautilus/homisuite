export type RoomTaskStatus = 'to_clean' | 'in_progress' | 'cleaned' | 'inspected'
export type RoomTaskPriority = 'bassa' | 'media' | 'alta'
export type HousekeepingDepartment = 'reception' | 'housekeeping' | 'maintenance' | 'porter'
export type RoomTaskStayType = 'departure' | 'stayover'

// ---------------------------------------------------------------------------
// Reparti e mansioni -- hotel-configurable reparti, multi-department
// membership. See migration 20261228100000_housekeeping_multi_department.sql.
// ---------------------------------------------------------------------------
export interface Department {
  id: string
  property_id: string
  name: string
  // Set only on the four reparti pre-seeded from today's fixed enum;
  // null on any reparto the struttura creates itself.
  legacy_key: HousekeepingDepartment | null
  active: boolean
  sort_order: number
}

// ---------------------------------------------------------------------------
// Allegati (Ordini e fornitori, Manutenzione, Pulizia camera)
// ---------------------------------------------------------------------------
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

export interface RoomTask {
  id: string
  property_id: string
  room_number: string
  task_date: string
  status: RoomTaskStatus
  priority: RoomTaskPriority
  stay_type: RoomTaskStayType
  // Only set when stay_type = 'stayover' -- which night of the stay this
  // is (1 = first night), used to decide which recurring checklist items
  // (recurrence_every_days) are due today. Always null for a departure.
  stay_night: number | null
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

export interface ChecklistTemplate {
  id: string
  property_id: string
  name: string
  is_default: boolean
  sort_order: number
  created_at: string
  updated_at: string
}

export interface ChecklistItem {
  id: string
  property_id: string
  template_id: string
  label: string
  sort_order: number
  // Stayover tasks only: due when stay_night % recurrence_every_days = 0.
  // Ignored on a departure task (always due -- full clean). 1 = every day.
  recurrence_every_days: number
  created_at: string
}

export interface RoomChecklistOverride {
  id: string
  property_id: string
  room_number: string
  template_id: string
}

// Housekeeping staff_profiles are hotel_id-keyed (pre-Core), not Core
// profiles -- see the migration's own header. housekeeping_staff_roster()
// is the only way this app reads them, already scoped to this property.
export interface StaffRosterRow {
  id: string
  name: string
  department: HousekeepingDepartment
}

export const ROOM_TASK_STATUS_LABELS: Record<RoomTaskStatus, string> = {
  to_clean: 'Da pulire',
  in_progress: 'In corso',
  cleaned: 'Pulita',
  inspected: 'Ispezionata',
}

export const ROOM_TASK_PRIORITY_LABELS: Record<RoomTaskPriority, string> = {
  alta: 'Alta',
  media: 'Media',
  bassa: 'Bassa',
}

export const ROOM_TASK_PRIORITY_RANK: Record<RoomTaskPriority, number> = {
  alta: 0,
  media: 1,
  bassa: 2,
}

export const ROOM_TASK_STAY_TYPE_LABELS: Record<RoomTaskStayType, string> = {
  departure: 'Partenza',
  stayover: 'Fermata',
}

export function recurrenceLabel(everyDays: number): string {
  return everyDays <= 1 ? 'Ogni giorno' : `Ogni ${everyDays} giorni`
}

// ---------------------------------------------------------------------------
// Manutenzione
// ---------------------------------------------------------------------------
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
  origin_guest_request_id: string | null
  escalation_reason: MaintenanceTicketEscalationReason | null
  escalation_detail: string | null
  escalation_next_step: string | null
  note: string
  resolved_at: string | null
  created_at: string
  updated_at: string
}

// From housekeeping_maintenance_origin_candidates() -- open Room Request
// guest requests tagged maintenance, not yet linked to a ticket.
export interface MaintenanceOriginCandidate {
  id: string
  room_number: string
  note: string | null
  request_type_name: string | null
  created_at: string
}

export const MAINTENANCE_PRIORITY_LABELS: Record<MaintenanceTicketPriority, string> = {
  urgente: 'Urgente',
  media: 'Media',
  bassa: 'Bassa',
}

export const MAINTENANCE_PRIORITY_RANK: Record<MaintenanceTicketPriority, number> = {
  urgente: 0,
  media: 1,
  bassa: 2,
}

export const MAINTENANCE_STATUS_LABELS: Record<MaintenanceTicketStatus, string> = {
  segnalato: 'Segnalato',
  in_corso: 'In corso',
  scalato: 'Scalato',
  risolto: 'Risolto',
}

export const MAINTENANCE_ESCALATION_REASON_LABELS: Record<MaintenanceTicketEscalationReason, string> = {
  azienda_esterna: 'Serve un\u2019azienda esterna',
  componentistica: 'Servono dei pezzi di ricambio',
}

// ---------------------------------------------------------------------------
// Ordini e fornitori
// ---------------------------------------------------------------------------
// consegnato: at the property. catalogato: linked to an inventory item.
// immagazzinato: put away in a storage location, quantity added to stock.
export type SupplierOrderStatus = 'richiesto' | 'ordinato' | 'consegnato' | 'catalogato' | 'immagazzinato'

export interface StorageLocation {
  id: string
  property_id: string
  name: string
  created_at: string
  updated_at: string
}

export interface Supplier {
  id: string
  property_id: string
  name: string
  category: string | null
  contact_name: string | null
  phone: string | null
  email: string | null
  active: boolean
  created_at: string
  updated_at: string
}

export interface ItemCategory {
  id: string
  property_id: string
  name: string
  sort_order: number
  created_at: string
  updated_at: string
}

export interface InventoryItem {
  id: string
  property_id: string
  name: string
  category_id: string | null
  stock_quantity: number
  reorder_threshold: number
  preferred_supplier_id: string | null
  storage_location_id: string | null
  storage_detail: string
  created_at: string
  updated_at: string
}

export interface SupplierOrder {
  id: string
  property_id: string
  supplier_id: string
  item_id: string | null
  item_description: string
  quantity: number
  status: SupplierOrderStatus
  order_date: string
  total_amount: number | null
  note: string
  // Set if and only if status is 'immagazzinato' (enforced by the database).
  storage_location_id: string | null
  storage_detail: string
  created_at: string
  updated_at: string
}

export const SUPPLIER_ORDER_STATUS_LABELS: Record<SupplierOrderStatus, string> = {
  richiesto: 'Richiesto',
  ordinato: 'Ordinato',
  consegnato: 'Consegnato',
  catalogato: 'Catalogato',
  immagazzinato: 'Immagazzinato',
}

// ---------------------------------------------------------------------------
// Calendario
// ---------------------------------------------------------------------------
export type CalendarActivityKind = 'manutenzione' | 'pulizia_profonda' | 'check_struttura'
export type CalendarRecurrence = 'none' | 'weekly' | 'monthly' | 'quarterly' | 'semiannual' | 'yearly'

export interface CalendarActivity {
  id: string
  property_id: string
  kind: CalendarActivityKind
  title: string
  // Both null: the whole property.
  room_number: string | null
  area: string | null
  // First occurrence; the others follow from recurrence.
  scheduled_date: string
  start_time: string | null
  recurrence: CalendarRecurrence
  recurrence_until: string | null
  completed_dates: string[]
  assigned_staff_id: string | null
  note: string
  created_at: string
  updated_at: string
}

export const CALENDAR_KIND_LABELS: Record<CalendarActivityKind, string> = {
  manutenzione: 'Manutenzione',
  pulizia_profonda: 'Pulizia profonda',
  check_struttura: 'Check struttura',
}

export const CALENDAR_RECURRENCE_LABELS: Record<CalendarRecurrence, string> = {
  none: 'Non si ripete',
  weekly: 'Ogni settimana',
  monthly: 'Ogni mese',
  quarterly: 'Ogni 3 mesi',
  semiannual: 'Ogni 6 mesi',
  yearly: 'Ogni anno',
}

// ---------------------------------------------------------------------------
// Messaggi (cross-app con staff.homisuite.com -- vedi housekeeping_messages)
// ---------------------------------------------------------------------------
export type HousekeepingMessageKind = 'free' | 'canned' | 'system'

export interface HousekeepingMessage {
  id: string
  property_id: string
  room_number: string | null
  sender_profile_id: string
  sender_name: string
  sender_department: HousekeepingDepartment | null
  target_department: HousekeepingDepartment | null
  // The real, hotel-configurable reparto -- see 20261228110000. Kept in
  // sync with the enum columns above by a trigger; prefer these for any
  // new code (the Messaggi module), the enum stays for old callers.
  sender_department_id: string | null
  target_department_id: string | null
  body: string
  phrase_code: string | null
  kind: HousekeepingMessageKind
  created_at: string
}
