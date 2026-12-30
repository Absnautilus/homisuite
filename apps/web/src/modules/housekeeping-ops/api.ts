import type { SupabaseClient } from '@supabase/supabase-js'
import type { Attachment, AttachmentEntityType, CalendarActivity, ChecklistItem, ChecklistTemplate, Department, HousekeepingDepartment, HousekeepingMessage, InventoryItem, ItemCategory, MaintenanceOriginCandidate, MaintenanceTicket, MaintenanceTicketPriority, MaintenanceTicketStatus, RoomChecklistOverride, RoomTask, RoomTaskPriority, RoomTaskStatus, RoomTaskStayType, StaffRosterRow, StorageLocation, Supplier, SupplierOrder } from './types'

const ATTACHMENTS_BUCKET = 'housekeeping-attachments'

// Untyped SupabaseClient, same escape hatch Specials'/Dining's own api.ts
// use: the shared Database type (core-sdk) doesn't know about this
// module's tables.

// Same guard as Specials' own mutateOneOrThrow: a Supabase .update()/
// .delete() with no matching row (RLS silently filtered it out, or the id
// is simply wrong) returns `error: null` and an empty result, not an error.
async function mutateOneOrThrow(client: SupabaseClient, table: string, idColumn: string, idValue: string, op: 'update' | 'delete', changes: Record<string, unknown> = {}): Promise<void> {
  const query = op === 'update' ? client.from(table).update(changes).eq(idColumn, idValue) : client.from(table).delete().eq(idColumn, idValue)
  const { data, error } = await query.select(idColumn)
  if (error) throw error
  if (!data || data.length === 0) {
    throw new Error(`${op} on ${table} affected no rows -- not found, or not permitted`)
  }
}

// ---------------------------------------------------------------------------
// Core rooms/stays bridge -- real rooms + today's checkouts for "Camere di
// oggi", instead of a manager typing every room number by hand. Same
// core_hotel_id_for_property() RPC (permission-checked: core.rooms.read/
// core.stays.read/core.property.manage/core.staff.manage) and legacy
// hotel_id-keyed rooms/stays tables HotelCorePages.tsx's Camere/Soggiorni
// admin already uses -- the Core SDK's typed schema doesn't know these
// tables either, same untyped-client escape hatch as there. Callers treat a
// null hotelId (no mapping, or none of those permissions) as "not
// available here" and fall back to manual room-number entry -- this never
// blocks the board, it only offers a shortcut when it can.
export async function getCoreHotelIdForProperty(client: SupabaseClient, propertyId: string): Promise<string | null> {
  const { data, error } = await client.rpc('core_hotel_id_for_property', { p_property_id: propertyId })
  if (error) throw error
  return (data as string | null) ?? null
}

export interface CoreRoomOption {
  id: string
  room_number: string
  // housekeeping-ops UX proposal phase 4 (rooms.zone) -- null until a
  // manager sets it; the Piano/zona view falls back to grouping by the
  // room_number's own floor digits, same as apps/staff's own fallback.
  zone: string | null
}

export async function listCoreActiveRooms(client: SupabaseClient, hotelId: string): Promise<CoreRoomOption[]> {
  const { data, error } = await client.from('rooms').select('id,room_number,zone').eq('hotel_id', hotelId).eq('active', true).order('room_number')
  if (error) throw error
  return (data ?? []) as CoreRoomOption[]
}

export interface CoreCheckout {
  room_id: string
  room_number: string
  guest_last_name: string
  check_out_at: string
}

// Active stays checking out within [startOfDayIso, endOfDayIso) -- the
// board's own "genera da oggi" shortcut: every room a guest is leaving
// today needs a cleaning pass, whether or not a manager remembered to add
// it by hand.
export async function listTodayCheckouts(client: SupabaseClient, hotelId: string, startOfDayIso: string, endOfDayIso: string): Promise<CoreCheckout[]> {
  const { data, error } = await client
    .from('stays')
    .select('room_id,guest_last_name,check_out_at,rooms(room_number)')
    .eq('hotel_id', hotelId)
    .eq('status', 'active')
    .gte('check_out_at', startOfDayIso)
    .lt('check_out_at', endOfDayIso)
  if (error) throw error
  return ((data ?? []) as unknown as Array<{ room_id: string; guest_last_name: string; check_out_at: string; rooms: { room_number: string } | null }>)
    .filter((row) => row.rooms)
    .map((row) => ({ room_id: row.room_id, room_number: row.rooms!.room_number, guest_last_name: row.guest_last_name, check_out_at: row.check_out_at }))
}

export interface CoreStayover {
  room_id: string
  room_number: string
  guest_last_name: string
  check_in_at: string
}

// Active stays NOT checking out today (the complement of listTodayCheckouts):
// a guest who's staying another night still needs their room looked after,
// just with a lighter, recurrence-driven checklist instead of a full clean --
// see stay_type/stay_night on housekeeping_room_tasks. endOfDayIso is the
// same "start of tomorrow" boundary listTodayCheckouts uses.
export async function listTodayStayovers(client: SupabaseClient, hotelId: string, endOfDayIso: string): Promise<CoreStayover[]> {
  const { data, error } = await client
    .from('stays')
    .select('room_id,guest_last_name,check_in_at,check_out_at,rooms(room_number)')
    .eq('hotel_id', hotelId)
    .eq('status', 'active')
    .gte('check_out_at', endOfDayIso)
  if (error) throw error
  return ((data ?? []) as unknown as Array<{ room_id: string; guest_last_name: string; check_in_at: string; rooms: { room_number: string } | null }>)
    .filter((row) => row.rooms)
    .map((row) => ({ room_id: row.room_id, room_number: row.rooms!.room_number, guest_last_name: row.guest_last_name, check_in_at: row.check_in_at }))
}

// stay_night = which night of the stay taskDate is (1 = check-in night),
// the same classification guest_set_do_not_disturb() computes server-side.
export function nightsSinceCheckIn(checkInIso: string, taskDateIso: string): number {
  const checkIn = new Date(checkInIso)
  const checkInDay = Date.UTC(checkIn.getFullYear(), checkIn.getMonth(), checkIn.getDate())
  const [y, m, d] = taskDateIso.split('-').map(Number)
  const taskDay = Date.UTC(y, m - 1, d)
  return Math.max(1, Math.round((taskDay - checkInDay) / 86400000) + 1)
}

// ---------------------------------------------------------------------------
// Room board ("Camere di oggi")
// ---------------------------------------------------------------------------
export async function listRoomTasks(client: SupabaseClient, propertyId: string, taskDate: string): Promise<RoomTask[]> {
  const { data, error } = await client
    .from('housekeeping_room_tasks')
    .select('*')
    .eq('property_id', propertyId)
    .eq('task_date', taskDate)
    .order('room_number')
  if (error) throw error
  return data as RoomTask[]
}

export function subscribeToRoomTasks(client: SupabaseClient, propertyId: string, onChange: () => void): () => void {
  const channel = client
    .channel(`housekeeping-room-tasks-${propertyId}-${crypto.randomUUID()}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'housekeeping_room_tasks', filter: `property_id=eq.${propertyId}` }, onChange)
    .subscribe()
  return () => {
    client.removeChannel(channel)
  }
}

export interface CreateRoomTaskInput {
  room_number: string
  task_date: string
  priority: RoomTaskPriority
  stay_type: RoomTaskStayType
  stay_night: number | null
  do_not_disturb: boolean
  clean_window_start: string | null
  clean_window_end: string | null
  checklist_template_id: string | null
  note: string
}

// Rooms aren't yet read from Core (core.rooms.read/stays.read) here -- a
// manager adds today's rooms by number, same as Specials' own staff-created
// orders. See docs/architecture notes: wiring this to the real Core room
// list and today's check-in/out is a follow-up, not this first slice.
export async function createRoomTask(client: SupabaseClient, propertyId: string, input: CreateRoomTaskInput): Promise<RoomTask> {
  const { data, error } = await client
    .from('housekeeping_room_tasks')
    .insert({ ...input, property_id: propertyId })
    .select('*')
    .single()
  if (error) throw error
  return data as RoomTask
}

export async function updateRoomTaskPriority(client: SupabaseClient, id: string, priority: RoomTaskPriority): Promise<void> {
  await mutateOneOrThrow(client, 'housekeeping_room_tasks', 'id', id, 'update', { priority })
}

export async function updateRoomTaskAssignee(client: SupabaseClient, id: string, assignedStaffId: string | null): Promise<void> {
  await mutateOneOrThrow(client, 'housekeeping_room_tasks', 'id', id, 'update', { assigned_staff_id: assignedStaffId })
}

export async function startRoomTask(client: SupabaseClient, id: string): Promise<void> {
  await mutateOneOrThrow(client, 'housekeeping_room_tasks', 'id', id, 'update', {
    status: 'in_progress',
    started_at: new Date().toISOString(),
  })
}

export async function completeRoomTask(client: SupabaseClient, id: string): Promise<void> {
  await mutateOneOrThrow(client, 'housekeeping_room_tasks', 'id', id, 'update', {
    status: 'cleaned',
    completed_at: new Date().toISOString(),
  })
}

export async function inspectRoomTask(client: SupabaseClient, id: string, inspectedBy: string | null): Promise<void> {
  await mutateOneOrThrow(client, 'housekeeping_room_tasks', 'id', id, 'update', {
    status: 'inspected',
    inspected_at: new Date().toISOString(),
    inspected_by: inspectedBy,
  })
}

// Jumps straight to any target status -- the Kanban view's drag&drop needs
// this (a card can be dropped on any column, not just the next stage in
// sequence), unlike the table's own start/complete/inspectRoomTask buttons
// which only ever advance one stage at a time. Sets/clears timestamps for
// whichever stages the jump skips past or steps back from.
export async function setRoomTaskStatus(client: SupabaseClient, id: string, status: RoomTaskStatus): Promise<void> {
  const now = new Date().toISOString()
  const changes: Record<string, unknown> = { status }
  if (status === 'to_clean') {
    changes.started_at = null
    changes.completed_at = null
    changes.inspected_at = null
    changes.inspected_by = null
  } else if (status === 'in_progress') {
    changes.started_at = now
    changes.completed_at = null
    changes.inspected_at = null
    changes.inspected_by = null
  } else if (status === 'cleaned') {
    changes.completed_at = now
    changes.inspected_at = null
    changes.inspected_by = null
  } else {
    changes.inspected_at = now
  }
  await mutateOneOrThrow(client, 'housekeeping_room_tasks', 'id', id, 'update', changes)
}

// DND is manager-only (housekeeping_room_tasks_guard_staff_columns) -- this
// is the quick row-level toggle in Pulizia camera, not the guest-facing
// guest_set_do_not_disturb() RPC guests use from their own app.
export async function updateRoomTaskDoNotDisturb(client: SupabaseClient, id: string, doNotDisturb: boolean): Promise<void> {
  await mutateOneOrThrow(client, 'housekeeping_room_tasks', 'id', id, 'update', { do_not_disturb: doNotDisturb })
}

export async function toggleRoomTaskChecklistItem(client: SupabaseClient, task: RoomTask, itemId: string, checked: boolean): Promise<void> {
  const next = checked
    ? Array.from(new Set([...task.checked_item_ids, itemId]))
    : task.checked_item_ids.filter((existing) => existing !== itemId)
  await mutateOneOrThrow(client, 'housekeeping_room_tasks', 'id', task.id, 'update', { checked_item_ids: next })
}

export async function deleteRoomTask(client: SupabaseClient, id: string): Promise<void> {
  await mutateOneOrThrow(client, 'housekeeping_room_tasks', 'id', id, 'delete')
}

export async function updateRoomTask(
  client: SupabaseClient,
  id: string,
  changes: Partial<CreateRoomTaskInput>,
): Promise<void> {
  await mutateOneOrThrow(client, 'housekeeping_room_tasks', 'id', id, 'update', changes)
}

// Steps a task's status back one stage, clearing the timestamp(s) that
// stage set -- the mirror image of start/complete/inspectRoomTask, for an
// "undo" action on a status set by mistake.
export async function revertRoomTaskStatus(client: SupabaseClient, task: RoomTask): Promise<void> {
  if (task.status === 'inspected') {
    await mutateOneOrThrow(client, 'housekeeping_room_tasks', 'id', task.id, 'update', {
      status: 'cleaned',
      inspected_at: null,
      inspected_by: null,
    })
    return
  }
  if (task.status === 'cleaned') {
    await mutateOneOrThrow(client, 'housekeeping_room_tasks', 'id', task.id, 'update', {
      status: 'in_progress',
      completed_at: null,
    })
    return
  }
  if (task.status === 'in_progress') {
    await mutateOneOrThrow(client, 'housekeeping_room_tasks', 'id', task.id, 'update', {
      status: 'to_clean',
      started_at: null,
    })
  }
}

// ---------------------------------------------------------------------------
// Staff roster (assignment picker)
// ---------------------------------------------------------------------------
export async function listStaffRoster(client: SupabaseClient, propertyId: string): Promise<StaffRosterRow[]> {
  const { data, error } = await client.rpc('housekeeping_staff_roster', { p_property_id: propertyId })
  if (error) throw error
  return (data ?? []) as StaffRosterRow[]
}

// ---------------------------------------------------------------------------
// Reparti e mansioni -- hotel-configurable departments, multi-department
// membership for job titles and for both staff identity systems. See
// 20261228100000_housekeeping_multi_department.sql.
// ---------------------------------------------------------------------------
export async function listDepartments(client: SupabaseClient, propertyId: string): Promise<Department[]> {
  const { data, error } = await client
    .from('departments')
    .select('*')
    .eq('property_id', propertyId)
    .order('sort_order')
  if (error) throw error
  return data as Department[]
}

export async function createDepartment(client: SupabaseClient, propertyId: string, name: string): Promise<Department> {
  const { data, error } = await client.from('departments').insert({ property_id: propertyId, name }).select('*').single()
  if (error) throw error
  return data as Department
}

export async function updateDepartment(client: SupabaseClient, id: string, changes: { name?: string; active?: boolean }): Promise<void> {
  const { error } = await client.from('departments').update(changes).eq('id', id)
  if (error) throw error
}

// job_title_departments -- which reparti a mansione belongs to by default
// (suggestion/prefill only, never authoritative for access -- see the
// migration's own header).
export async function listJobTitleDepartmentIds(client: SupabaseClient, jobTitleIds: string[]): Promise<Map<string, string[]>> {
  const result = new Map<string, string[]>()
  if (jobTitleIds.length === 0) return result
  const { data, error } = await client.from('job_title_departments').select('job_title_id, department_id').in('job_title_id', jobTitleIds)
  if (error) throw error
  for (const row of (data ?? []) as { job_title_id: string; department_id: string }[]) {
    const list = result.get(row.job_title_id)
    if (list) list.push(row.department_id)
    else result.set(row.job_title_id, [row.department_id])
  }
  return result
}

export async function setJobTitleDepartments(client: SupabaseClient, jobTitleId: string, departmentIds: string[]): Promise<void> {
  const { error: deleteError } = await client.from('job_title_departments').delete().eq('job_title_id', jobTitleId)
  if (deleteError) throw deleteError
  if (departmentIds.length === 0) return
  const { error: insertError } = await client.from('job_title_departments').insert(departmentIds.map((departmentId) => ({ job_title_id: jobTitleId, department_id: departmentId })))
  if (insertError) throw insertError
}

// property_staff_departments -- the authoritative reparto membership for a
// Core team member (property_id, profile_id).
export async function listPropertyStaffDepartmentIds(client: SupabaseClient, propertyId: string, profileIds: string[]): Promise<Map<string, string[]>> {
  const result = new Map<string, string[]>()
  if (profileIds.length === 0) return result
  const { data, error } = await client.from('property_staff_departments').select('profile_id, department_id').eq('property_id', propertyId).in('profile_id', profileIds)
  if (error) throw error
  for (const row of (data ?? []) as { profile_id: string; department_id: string }[]) {
    const list = result.get(row.profile_id)
    if (list) list.push(row.department_id)
    else result.set(row.profile_id, [row.department_id])
  }
  return result
}

export async function setPropertyStaffDepartments(client: SupabaseClient, propertyId: string, profileId: string, departmentIds: string[]): Promise<void> {
  const { error: deleteError } = await client.from('property_staff_departments').delete().eq('property_id', propertyId).eq('profile_id', profileId)
  if (deleteError) throw deleteError
  if (departmentIds.length === 0) return
  const { error: insertError } = await client.from('property_staff_departments').insert(departmentIds.map((departmentId) => ({ property_id: propertyId, profile_id: profileId, department_id: departmentId })))
  if (insertError) throw insertError
}

// staff_profile_departments -- the authoritative reparto membership for a
// legacy PIN account (staff_profiles, no job title concept at all).
export async function listStaffProfileDepartmentIds(client: SupabaseClient, staffProfileIds: string[]): Promise<Map<string, string[]>> {
  const result = new Map<string, string[]>()
  if (staffProfileIds.length === 0) return result
  const { data, error } = await client.from('staff_profile_departments').select('staff_profile_id, department_id').in('staff_profile_id', staffProfileIds)
  if (error) throw error
  for (const row of (data ?? []) as { staff_profile_id: string; department_id: string }[]) {
    const list = result.get(row.staff_profile_id)
    if (list) list.push(row.department_id)
    else result.set(row.staff_profile_id, [row.department_id])
  }
  return result
}

export async function setStaffProfileDepartments(client: SupabaseClient, staffProfileId: string, departmentIds: string[]): Promise<void> {
  const { error: deleteError } = await client.from('staff_profile_departments').delete().eq('staff_profile_id', staffProfileId)
  if (deleteError) throw deleteError
  if (departmentIds.length === 0) return
  const { error: insertError } = await client.from('staff_profile_departments').insert(departmentIds.map((departmentId) => ({ staff_profile_id: staffProfileId, department_id: departmentId })))
  if (insertError) throw insertError
}

// ---------------------------------------------------------------------------
// Checklist templates
// ---------------------------------------------------------------------------
export async function listChecklistTemplates(client: SupabaseClient, propertyId: string): Promise<ChecklistTemplate[]> {
  const { data, error } = await client
    .from('housekeeping_checklist_templates')
    .select('*')
    .eq('property_id', propertyId)
    .order('sort_order')
  if (error) throw error
  return data as ChecklistTemplate[]
}

export function subscribeToChecklistTemplates(client: SupabaseClient, propertyId: string, onChange: () => void): () => void {
  const channel = client
    .channel(`housekeeping-checklist-templates-${propertyId}-${crypto.randomUUID()}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'housekeeping_checklist_templates', filter: `property_id=eq.${propertyId}` }, onChange)
    .subscribe()
  return () => {
    client.removeChannel(channel)
  }
}

export async function listChecklistItems(client: SupabaseClient, propertyId: string): Promise<ChecklistItem[]> {
  const { data, error } = await client
    .from('housekeeping_checklist_items')
    .select('*')
    .eq('property_id', propertyId)
    .order('sort_order')
  if (error) throw error
  return data as ChecklistItem[]
}

export async function listRoomChecklistOverrides(client: SupabaseClient, propertyId: string): Promise<RoomChecklistOverride[]> {
  const { data, error } = await client
    .from('housekeeping_room_checklist_overrides')
    .select('*')
    .eq('property_id', propertyId)
  if (error) throw error
  return data as RoomChecklistOverride[]
}

export async function createChecklistTemplate(client: SupabaseClient, propertyId: string, name: string): Promise<ChecklistTemplate> {
  const { data, error } = await client
    .from('housekeeping_checklist_templates')
    .insert({ property_id: propertyId, name })
    .select('*')
    .single()
  if (error) throw error
  return data as ChecklistTemplate
}

export async function updateChecklistTemplate(client: SupabaseClient, id: string, changes: Partial<Pick<ChecklistTemplate, 'name' | 'is_default' | 'sort_order'>>): Promise<void> {
  await mutateOneOrThrow(client, 'housekeeping_checklist_templates', 'id', id, 'update', changes)
}

export async function deleteChecklistTemplate(client: SupabaseClient, id: string): Promise<void> {
  await mutateOneOrThrow(client, 'housekeeping_checklist_templates', 'id', id, 'delete')
}

export async function createChecklistItem(client: SupabaseClient, propertyId: string, templateId: string, label: string, sortOrder: number): Promise<ChecklistItem> {
  const { data, error } = await client
    .from('housekeeping_checklist_items')
    .insert({ property_id: propertyId, template_id: templateId, label, sort_order: sortOrder })
    .select('*')
    .single()
  if (error) throw error
  return data as ChecklistItem
}

export async function updateChecklistItem(client: SupabaseClient, id: string, changes: Partial<Pick<ChecklistItem, 'label' | 'sort_order' | 'recurrence_every_days'>>): Promise<void> {
  await mutateOneOrThrow(client, 'housekeeping_checklist_items', 'id', id, 'update', changes)
}

export async function deleteChecklistItem(client: SupabaseClient, id: string): Promise<void> {
  await mutateOneOrThrow(client, 'housekeeping_checklist_items', 'id', id, 'delete')
}

// ---------------------------------------------------------------------------
// Manutenzione
// ---------------------------------------------------------------------------
export async function listMaintenanceTickets(client: SupabaseClient, propertyId: string): Promise<MaintenanceTicket[]> {
  const { data, error } = await client
    .from('housekeeping_maintenance_tickets')
    .select('*')
    .eq('property_id', propertyId)
    .order('created_at', { ascending: false })
  if (error) throw error
  return data as MaintenanceTicket[]
}

export function subscribeToMaintenanceTickets(client: SupabaseClient, propertyId: string, onChange: () => void): () => void {
  const channel = client
    .channel(`housekeeping-maintenance-${propertyId}-${crypto.randomUUID()}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'housekeeping_maintenance_tickets', filter: `property_id=eq.${propertyId}` }, onChange)
    .subscribe()
  return () => {
    client.removeChannel(channel)
  }
}

export async function listMaintenanceOriginCandidates(client: SupabaseClient, propertyId: string): Promise<MaintenanceOriginCandidate[]> {
  const { data, error } = await client.rpc('housekeeping_maintenance_origin_candidates', { p_property_id: propertyId })
  if (error) throw error
  return (data ?? []) as MaintenanceOriginCandidate[]
}

export interface CreateMaintenanceTicketInput {
  room_number: string | null
  area: string | null
  title: string
  priority: MaintenanceTicketPriority
  origin_guest_request_id: string | null
  note: string
}

export async function createMaintenanceTicket(client: SupabaseClient, propertyId: string, input: CreateMaintenanceTicketInput): Promise<MaintenanceTicket> {
  const { data, error } = await client
    .from('housekeeping_maintenance_tickets')
    .insert({ ...input, property_id: propertyId })
    .select('*')
    .single()
  if (error) throw error
  return data as MaintenanceTicket
}

// Manager assigns (or reassigns) a ticket to staff -- moves it to "in
// corso" the first time it's assigned, same as the mockup's lone
// assignee-driven transition (no separate "prendi in carico" button in
// this Manager view; that belongs to the staff app).
export async function assignMaintenanceTicket(client: SupabaseClient, id: string, assignedStaffId: string | null): Promise<void> {
  await mutateOneOrThrow(client, 'housekeeping_maintenance_tickets', 'id', id, 'update', {
    assigned_staff_id: assignedStaffId,
    status: assignedStaffId ? 'in_corso' : 'segnalato',
  })
}

export async function resolveMaintenanceTicket(client: SupabaseClient, id: string): Promise<void> {
  await mutateOneOrThrow(client, 'housekeeping_maintenance_tickets', 'id', id, 'update', {
    status: 'risolto',
    resolved_at: new Date().toISOString(),
  })
}

// Reverts a resolved ticket back to "in corso" (clearing resolved_at), or
// an assigned one back to "segnalato" (clearing the assignee) -- the
// mirror image of resolveMaintenanceTicket/assignMaintenanceTicket, for
// an "undo" action on a status set by mistake.
export async function revertMaintenanceTicketStatus(client: SupabaseClient, ticket: MaintenanceTicket): Promise<void> {
  if (ticket.status === 'risolto') {
    await mutateOneOrThrow(client, 'housekeeping_maintenance_tickets', 'id', ticket.id, 'update', {
      status: 'in_corso',
      resolved_at: null,
    })
    return
  }
  await mutateOneOrThrow(client, 'housekeeping_maintenance_tickets', 'id', ticket.id, 'update', {
    status: 'segnalato',
    assigned_staff_id: null,
  })
}

// Free manual status change (the Stato column's own dropdown, for anyone
// with housekeeping.manage) -- distinct from the Risolto flag, which only
// ever toggles the resolved/not-resolved edge. Keeps resolved_at in sync
// either way, since it's what "Risolti oggi" filters on.
export async function setMaintenanceTicketStatus(client: SupabaseClient, ticket: MaintenanceTicket, status: MaintenanceTicketStatus): Promise<void> {
  await mutateOneOrThrow(client, 'housekeeping_maintenance_tickets', 'id', ticket.id, 'update', {
    status,
    resolved_at: status === 'risolto' ? new Date().toISOString() : null,
  })
}

export async function updateMaintenanceTicket(
  client: SupabaseClient,
  id: string,
  changes: Partial<CreateMaintenanceTicketInput>,
): Promise<void> {
  await mutateOneOrThrow(client, 'housekeeping_maintenance_tickets', 'id', id, 'update', changes)
}

export async function deleteMaintenanceTicket(client: SupabaseClient, id: string): Promise<void> {
  await mutateOneOrThrow(client, 'housekeeping_maintenance_tickets', 'id', id, 'delete')
}

// ---------------------------------------------------------------------------
// Ordini e fornitori
// ---------------------------------------------------------------------------
export async function listItemCategories(client: SupabaseClient, propertyId: string): Promise<ItemCategory[]> {
  const { data, error } = await client.from('housekeeping_item_categories').select('*').eq('property_id', propertyId).order('sort_order')
  if (error) throw error
  return data as ItemCategory[]
}

export function subscribeToItemCategories(client: SupabaseClient, propertyId: string, onChange: () => void): () => void {
  const channel = client
    .channel(`housekeeping-item-categories-${propertyId}-${crypto.randomUUID()}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'housekeeping_item_categories', filter: `property_id=eq.${propertyId}` }, onChange)
    .subscribe()
  return () => {
    client.removeChannel(channel)
  }
}

export async function createItemCategory(client: SupabaseClient, propertyId: string, name: string, sortOrder: number): Promise<ItemCategory> {
  const { data, error } = await client
    .from('housekeeping_item_categories')
    .insert({ property_id: propertyId, name, sort_order: sortOrder })
    .select('*')
    .single()
  if (error) throw error
  return data as ItemCategory
}

export async function updateItemCategory(client: SupabaseClient, id: string, changes: Partial<Pick<ItemCategory, 'name' | 'sort_order'>>): Promise<void> {
  await mutateOneOrThrow(client, 'housekeeping_item_categories', 'id', id, 'update', changes)
}

export async function deleteItemCategory(client: SupabaseClient, id: string): Promise<void> {
  await mutateOneOrThrow(client, 'housekeeping_item_categories', 'id', id, 'delete')
}

export async function listSuppliers(client: SupabaseClient, propertyId: string): Promise<Supplier[]> {
  const { data, error } = await client.from('housekeeping_suppliers').select('*').eq('property_id', propertyId).order('name')
  if (error) throw error
  return data as Supplier[]
}

export function subscribeToSuppliers(client: SupabaseClient, propertyId: string, onChange: () => void): () => void {
  const channel = client
    .channel(`housekeeping-suppliers-${propertyId}-${crypto.randomUUID()}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'housekeeping_suppliers', filter: `property_id=eq.${propertyId}` }, onChange)
    .subscribe()
  return () => {
    client.removeChannel(channel)
  }
}

export interface CreateSupplierInput {
  name: string
  category: string | null
  contact_name: string | null
  phone: string | null
  email: string | null
}

export async function createSupplier(client: SupabaseClient, propertyId: string, input: CreateSupplierInput): Promise<Supplier> {
  const { data, error } = await client.from('housekeeping_suppliers').insert({ ...input, property_id: propertyId }).select('*').single()
  if (error) throw error
  return data as Supplier
}

export async function updateSupplier(client: SupabaseClient, id: string, changes: Partial<CreateSupplierInput & { active: boolean }>): Promise<void> {
  await mutateOneOrThrow(client, 'housekeeping_suppliers', 'id', id, 'update', changes)
}

export async function listInventoryItems(client: SupabaseClient, propertyId: string): Promise<InventoryItem[]> {
  const { data, error } = await client.from('housekeeping_inventory_items').select('*').eq('property_id', propertyId).order('name')
  if (error) throw error
  return data as InventoryItem[]
}

export function subscribeToInventoryItems(client: SupabaseClient, propertyId: string, onChange: () => void): () => void {
  const channel = client
    .channel(`housekeeping-inventory-${propertyId}-${crypto.randomUUID()}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'housekeeping_inventory_items', filter: `property_id=eq.${propertyId}` }, onChange)
    .subscribe()
  return () => {
    client.removeChannel(channel)
  }
}

export interface CreateInventoryItemInput {
  name: string
  category_id: string | null
  stock_quantity: number
  reorder_threshold: number
  preferred_supplier_id: string | null
  storage_location_id?: string | null
  storage_detail?: string
}

export async function createInventoryItem(client: SupabaseClient, propertyId: string, input: CreateInventoryItemInput): Promise<InventoryItem> {
  const { data, error } = await client.from('housekeeping_inventory_items').insert({ ...input, property_id: propertyId }).select('*').single()
  if (error) throw error
  return data as InventoryItem
}

export async function updateInventoryItem(client: SupabaseClient, id: string, changes: Partial<CreateInventoryItemInput>): Promise<void> {
  await mutateOneOrThrow(client, 'housekeeping_inventory_items', 'id', id, 'update', changes)
}

export async function deleteInventoryItem(client: SupabaseClient, id: string): Promise<void> {
  await mutateOneOrThrow(client, 'housekeeping_inventory_items', 'id', id, 'delete')
}

export async function listSupplierOrders(client: SupabaseClient, propertyId: string): Promise<SupplierOrder[]> {
  const { data, error } = await client.from('housekeeping_supplier_orders').select('*').eq('property_id', propertyId).order('order_date', { ascending: false })
  if (error) throw error
  return data as SupplierOrder[]
}

export function subscribeToSupplierOrders(client: SupabaseClient, propertyId: string, onChange: () => void): () => void {
  const channel = client
    .channel(`housekeeping-orders-${propertyId}-${crypto.randomUUID()}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'housekeeping_supplier_orders', filter: `property_id=eq.${propertyId}` }, onChange)
    .subscribe()
  return () => {
    client.removeChannel(channel)
  }
}

export interface CreateSupplierOrderInput {
  supplier_id: string
  item_id: string | null
  item_description: string
  quantity: number
  order_date: string
  total_amount: number | null
  note: string
}

export async function createSupplierOrder(client: SupabaseClient, propertyId: string, input: CreateSupplierOrderInput): Promise<SupplierOrder> {
  const { data, error } = await client.from('housekeeping_supplier_orders').insert({ ...input, property_id: propertyId }).select('*').single()
  if (error) throw error
  return data as SupplierOrder
}

// Everything a step of the warehouse flow can change. Always written
// together, so an order is never stored without a location or vice versa;
// the stock change happens in the same transaction (database trigger).
export type SupplierOrderProgress = Pick<SupplierOrder, 'status' | 'item_id' | 'storage_location_id' | 'storage_detail'>

export async function setSupplierOrderProgress(client: SupabaseClient, id: string, progress: SupplierOrderProgress): Promise<void> {
  const { status, item_id, storage_location_id, storage_detail } = progress
  await mutateOneOrThrow(client, 'housekeeping_supplier_orders', 'id', id, 'update', { status, item_id, storage_location_id, storage_detail })
}

export async function updateSupplierOrder(client: SupabaseClient, id: string, changes: Partial<CreateSupplierOrderInput & Pick<SupplierOrder, 'storage_location_id' | 'storage_detail'>>): Promise<void> {
  await mutateOneOrThrow(client, 'housekeeping_supplier_orders', 'id', id, 'update', changes)
}

export async function deleteSupplierOrder(client: SupabaseClient, id: string): Promise<void> {
  await mutateOneOrThrow(client, 'housekeeping_supplier_orders', 'id', id, 'delete')
}

// Undo of deleteSupplierOrder: same id, so its attachments still match.
export async function restoreSupplierOrder(client: SupabaseClient, order: SupplierOrder): Promise<void> {
  const { id, property_id, supplier_id, item_id, item_description, quantity, status, order_date, total_amount, note, storage_location_id, storage_detail } = order
  const { error } = await client.from('housekeeping_supplier_orders').insert({ id, property_id, supplier_id, item_id, item_description, quantity, status, order_date, total_amount, note, storage_location_id, storage_detail })
  if (error) throw error
}

export async function listStorageLocations(client: SupabaseClient, propertyId: string): Promise<StorageLocation[]> {
  const { data, error } = await client.from('housekeeping_storage_locations').select('*').eq('property_id', propertyId).order('name')
  if (error) throw error
  return data as StorageLocation[]
}

export function subscribeToStorageLocations(client: SupabaseClient, propertyId: string, onChange: () => void): () => void {
  const channel = client
    .channel(`housekeeping-storage-locations-${propertyId}-${crypto.randomUUID()}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'housekeeping_storage_locations', filter: `property_id=eq.${propertyId}` }, onChange)
    .subscribe()
  return () => {
    client.removeChannel(channel)
  }
}

// Pass id only to restore a location that was just deleted (undo).
export async function createStorageLocation(client: SupabaseClient, propertyId: string, name: string, id?: string): Promise<StorageLocation> {
  const { data, error } = await client.from('housekeeping_storage_locations').insert({ ...(id ? { id } : {}), property_id: propertyId, name }).select('*').single()
  if (error) throw error
  return data as StorageLocation
}

export async function updateStorageLocation(client: SupabaseClient, id: string, name: string): Promise<void> {
  await mutateOneOrThrow(client, 'housekeeping_storage_locations', 'id', id, 'update', { name })
}

export async function deleteStorageLocation(client: SupabaseClient, id: string): Promise<void> {
  await mutateOneOrThrow(client, 'housekeeping_storage_locations', 'id', id, 'delete')
}

// ---------------------------------------------------------------------------
// Allegati (PDF/immagini) -- condivisi tra Ordini, Manutenzione, Pulizia camera
// ---------------------------------------------------------------------------
export async function listAttachments(client: SupabaseClient, propertyId: string, entityType: AttachmentEntityType, entityIds: string[]): Promise<Attachment[]> {
  if (entityIds.length === 0) return []
  const { data, error } = await client
    .from('housekeeping_attachments')
    .select('*')
    .eq('property_id', propertyId)
    .eq('entity_type', entityType)
    .in('entity_id', entityIds)
    .order('created_at', { ascending: false })
  if (error) throw error
  return data as Attachment[]
}

export function subscribeToAttachments(client: SupabaseClient, propertyId: string, onChange: () => void): () => void {
  const channel = client
    .channel(`housekeeping-attachments-${propertyId}-${crypto.randomUUID()}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'housekeeping_attachments', filter: `property_id=eq.${propertyId}` }, onChange)
    .subscribe()
  return () => {
    client.removeChannel(channel)
  }
}

export async function uploadAttachment(
  client: SupabaseClient,
  propertyId: string,
  entityType: AttachmentEntityType,
  entityId: string,
  file: File,
  createdBy: string | null,
): Promise<Attachment> {
  const path = `${propertyId}/${entityType}/${entityId}/${crypto.randomUUID()}-${file.name}`
  const { error: uploadError } = await client.storage.from(ATTACHMENTS_BUCKET).upload(path, file, { contentType: file.type })
  if (uploadError) throw uploadError
  const { data, error } = await client
    .from('housekeeping_attachments')
    .insert({
      property_id: propertyId,
      entity_type: entityType,
      entity_id: entityId,
      storage_path: path,
      file_name: file.name,
      content_type: file.type,
      size_bytes: file.size,
      created_by: createdBy,
    })
    .select('*')
    .single()
  if (error) {
    await client.storage.from(ATTACHMENTS_BUCKET).remove([path])
    throw error
  }
  return data as Attachment
}

export async function deleteAttachment(client: SupabaseClient, attachment: Attachment): Promise<void> {
  const { error: storageError } = await client.storage.from(ATTACHMENTS_BUCKET).remove([attachment.storage_path])
  if (storageError) throw storageError
  await mutateOneOrThrow(client, 'housekeeping_attachments', 'id', attachment.id, 'delete')
}

export async function getAttachmentUrl(client: SupabaseClient, attachment: Attachment): Promise<string> {
  const { data, error } = await client.storage.from(ATTACHMENTS_BUCKET).createSignedUrl(attachment.storage_path, 60)
  if (error) throw error
  return data.signedUrl
}

// ---------------------------------------------------------------------------
// Messaggi -- shared with apps/staff (staff.homisuite.com) via the same
// housekeeping_messages table and RLS (has_permission(...,'housekeeping.view')
// here, housekeeping_staff_property_access(...) there): the whole point is
// one cross-app channel, not two separate systems that happen to look
// alike. See that migration's own header for why.
// ---------------------------------------------------------------------------
export async function listHousekeepingMessages(client: SupabaseClient, propertyId: string, limit = 100): Promise<HousekeepingMessage[]> {
  const { data, error } = await client
    .from('housekeeping_messages')
    .select('*')
    .eq('property_id', propertyId)
    .order('created_at', { ascending: false })
    .limit(limit)
  if (error) throw error
  return (data ?? []) as HousekeepingMessage[]
}

export function subscribeToHousekeepingMessages(client: SupabaseClient, propertyId: string, onMessage: (message: HousekeepingMessage) => void): () => void {
  const channel = client
    .channel(`core-housekeeping-messages-${propertyId}-${crypto.randomUUID()}`)
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'housekeeping_messages', filter: `property_id=eq.${propertyId}` }, (payload) => onMessage(payload.new as HousekeepingMessage))
    .subscribe()
  return () => {
    client.removeChannel(channel)
  }
}

export async function sendHousekeepingMessage(
  client: SupabaseClient,
  params: { propertyId: string; senderProfileId: string; senderName: string; senderDepartment: HousekeepingDepartment | null; targetDepartment: HousekeepingDepartment | null; body: string },
): Promise<void> {
  const { error } = await client.from('housekeeping_messages').insert({
    property_id: params.propertyId,
    sender_profile_id: params.senderProfileId,
    sender_name: params.senderName,
    sender_department: params.senderDepartment,
    target_department: params.targetDepartment,
    body: params.body,
    kind: 'free',
  })
  if (error) throw error
}

// My own property_staff_details.housekeeping_department, if any -- purely
// informational (tags a sent message with the sender's department badge);
// a Core account with no row there (most managers/admins) sends as null,
// same as apps/staff's own admin accounts do.
export async function getMyHousekeepingDepartment(client: SupabaseClient, propertyId: string, profileId: string): Promise<HousekeepingDepartment | null> {
  const { data, error } = await client
    .from('property_staff_details')
    .select('housekeeping_department')
    .eq('property_id', propertyId)
    .eq('profile_id', profileId)
    .maybeSingle()
  if (error) throw error
  return (data?.housekeeping_department as HousekeepingDepartment | null) ?? null
}

// Cross-device unread tracking for the shell bell (apps/staff keeps its
// existing transient-alert UX instead -- see housekeeping_messages'
// migration header).
export async function getHousekeepingMessagesLastReadAt(client: SupabaseClient, propertyId: string, profileId: string): Promise<string | null> {
  const { data, error } = await client
    .from('housekeeping_message_reads')
    .select('last_read_at')
    .eq('property_id', propertyId)
    .eq('profile_id', profileId)
    .maybeSingle()
  if (error) throw error
  return (data?.last_read_at as string | undefined) ?? null
}

export async function markHousekeepingMessagesRead(client: SupabaseClient, propertyId: string, profileId: string): Promise<void> {
  const { error } = await client
    .from('housekeeping_message_reads')
    .upsert({ profile_id: profileId, property_id: propertyId, last_read_at: new Date().toISOString() })
  if (error) throw error
}

// ---------------------------------------------------------------------------
// Calendario
// ---------------------------------------------------------------------------
export type CalendarActivityInput = Pick<CalendarActivity, 'kind' | 'title' | 'room_number' | 'area' | 'scheduled_date' | 'start_time' | 'recurrence' | 'recurrence_until' | 'assigned_staff_id' | 'note'>

export async function listCalendarActivities(client: SupabaseClient, propertyId: string): Promise<CalendarActivity[]> {
  const { data, error } = await client
    .from('housekeeping_calendar_activities')
    .select('*')
    .eq('property_id', propertyId)
    .order('scheduled_date')
  if (error) throw error
  return data as CalendarActivity[]
}

export function subscribeToCalendarActivities(client: SupabaseClient, propertyId: string, onChange: () => void): () => void {
  const table = { schema: 'public', table: 'housekeeping_calendar_activities' }
  const filter = `property_id=eq.${propertyId}`
  const channel = client
    .channel(`housekeeping-calendar-${propertyId}-${crypto.randomUUID()}`)
    .on('postgres_changes', { ...table, event: 'INSERT', filter }, onChange)
    .on('postgres_changes', { ...table, event: 'UPDATE', filter }, onChange)
    // Realtime can't filter deletes by property (the payload is only the id).
    .on('postgres_changes', { ...table, event: 'DELETE' }, onChange)
    .subscribe()
  return () => {
    client.removeChannel(channel)
  }
}

export async function createCalendarActivity(client: SupabaseClient, propertyId: string, input: CalendarActivityInput): Promise<CalendarActivity> {
  const { data, error } = await client
    .from('housekeeping_calendar_activities')
    .insert({ ...input, property_id: propertyId })
    .select('*')
    .single()
  if (error) throw error
  return data as CalendarActivity
}

// Undoes a delete: same id, same completed dates.
export async function restoreCalendarActivity(client: SupabaseClient, activity: CalendarActivity): Promise<void> {
  const { id, property_id, kind, title, room_number, area, scheduled_date, start_time, recurrence, recurrence_until, completed_dates, assigned_staff_id, note } = activity
  const { error } = await client
    .from('housekeeping_calendar_activities')
    .insert({ id, property_id, kind, title, room_number, area, scheduled_date, start_time, recurrence, recurrence_until, completed_dates, assigned_staff_id, note })
  if (error) throw error
}

export async function updateCalendarActivity(client: SupabaseClient, id: string, changes: Partial<CalendarActivityInput & Pick<CalendarActivity, 'completed_dates'>>): Promise<void> {
  await mutateOneOrThrow(client, 'housekeeping_calendar_activities', 'id', id, 'update', changes)
}

export async function deleteCalendarActivity(client: SupabaseClient, id: string): Promise<void> {
  await mutateOneOrThrow(client, 'housekeeping_calendar_activities', 'id', id, 'delete')
}

export async function setCalendarActivityDone(client: SupabaseClient, id: string, date: string, done: boolean): Promise<void> {
  const { error } = await client.rpc('housekeeping_calendar_set_done', { p_activity_id: id, p_date: date, p_done: done })
  if (error) throw error
}

// ---------------------------------------------------------------------------
// Messaggi -- canali per reparto (standalone Messaggi module). Reuses
// housekeeping_messages (see its own migration header for why this table
// is a single shared log, not a privacy boundary): a "channel" is just a
// filtered view of the same rows by target_department_id, "Tutti" being
// the null/broadcast case. The sender's own departments gate which
// channels they see in the picker; reads are also available more broadly
// since that long predates this module (nothing new is restricted here).
// ---------------------------------------------------------------------------
export async function listMyChannels(client: SupabaseClient, propertyId: string, profileId: string): Promise<Department[]> {
  const ids = await listPropertyStaffDepartmentIds(client, propertyId, [profileId])
  const myIds = new Set(ids.get(profileId) ?? [])
  if (myIds.size === 0) return []
  const all = await listDepartments(client, propertyId)
  return all.filter((dept) => dept.active && myIds.has(dept.id))
}

export async function listChannelMessages(client: SupabaseClient, propertyId: string, departmentId: string | null, limit = 100): Promise<HousekeepingMessage[]> {
  let query = client
    .from('housekeeping_messages')
    .select('*')
    .eq('property_id', propertyId)
    .order('created_at', { ascending: false })
    .limit(limit)
  query = departmentId ? query.eq('target_department_id', departmentId) : query.is('target_department_id', null)
  const { data, error } = await query
  if (error) throw error
  return (data ?? []) as HousekeepingMessage[]
}

export async function sendChannelMessage(
  client: SupabaseClient,
  params: { propertyId: string; senderProfileId: string; senderName: string; senderDepartmentId: string | null; targetDepartmentId: string | null; body: string },
): Promise<void> {
  const { error } = await client.from('housekeeping_messages').insert({
    property_id: params.propertyId,
    sender_profile_id: params.senderProfileId,
    sender_name: params.senderName,
    sender_department_id: params.senderDepartmentId,
    target_department_id: params.targetDepartmentId,
    body: params.body,
    kind: 'free',
  })
  if (error) throw error
}
