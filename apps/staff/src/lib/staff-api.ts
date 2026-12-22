import type { SupabaseClient } from '@supabase/supabase-js'
import type { Attachment, AttachmentEntityType, ChecklistItem, MaintenanceTicket, MaintenanceTicketStatus, RoomTask, StaffProfile, StaffProperty } from '@/lib/types'

const OPERATOR_EMAIL_DOMAIN = 'staff.local'
const ATTACHMENTS_BUCKET = 'housekeeping-attachments'

// Same synthetic-email convention create-staff-account (the edge function
// that provisions these accounts) already writes: a real Supabase Auth user
// per operatore, `${username}@staff.local` / the 6-digit PIN as its
// password. No new auth system -- this is the one that already exists.
export async function login(client: SupabaseClient, username: string, pin: string): Promise<void> {
  const email = `${username.trim().toLowerCase().replace(/\s+/g, '')}@${OPERATOR_EMAIL_DOMAIN}`
  const { error } = await client.auth.signInWithPassword({ email, password: pin })
  if (error) throw error
}

export async function logout(client: SupabaseClient): Promise<void> {
  await client.auth.signOut()
}

async function mutateOneOrThrow(client: SupabaseClient, table: string, idColumn: string, idValue: string, changes: Record<string, unknown>): Promise<void> {
  const { data, error } = await client.from(table).update(changes).eq(idColumn, idValue).select(idColumn)
  if (error) throw error
  if (!data || data.length === 0) throw new Error(`update on ${table} affected no rows -- not found, or not permitted`)
}

// ---------------------------------------------------------------------------
// Identity -- who's logged in, which property their hotel_id maps to
// ---------------------------------------------------------------------------
export interface StaffContext {
  profile: StaffProfile
  property: StaffProperty
}

export async function fetchStaffContext(client: SupabaseClient): Promise<StaffContext | null> {
  const { data, error } = await client.rpc('staff_my_context').maybeSingle()
  if (error) throw error
  if (!data) return null
  const row = data as {
    staff_id: string
    staff_name: string
    staff_role: 'admin' | 'operatore'
    department: 'housekeeping' | 'reception' | 'maintenance' | null
    hotel_id: string
    property_id: string
    property_name: string
  }
  return {
    profile: { id: row.staff_id, hotel_id: row.hotel_id, name: row.staff_name, role: row.staff_role, department: row.department },
    property: { id: row.property_id, name: row.property_name },
  }
}

// ---------------------------------------------------------------------------
// Camere (room tasks)
// ---------------------------------------------------------------------------
export async function listTodayRoomTasks(client: SupabaseClient, propertyId: string, taskDate: string): Promise<RoomTask[]> {
  const { data, error } = await client
    .from('housekeeping_room_tasks')
    .select('*')
    .eq('property_id', propertyId)
    .eq('task_date', taskDate)
    .order('room_number')
  if (error) throw error
  return data as RoomTask[]
}

export type StayBadge = 'departure' | 'staying'

// housekeeping_staff_today_stays() is a narrow, purpose-built RPC, not a
// straight RLS bridge onto rooms/stays: those carry guest_last_name/
// guest_pin and other guest-identity fields a cleaning/maintenance round
// has no reason to see. It returns only room_number + the two timestamps
// needed to tell "leaving today" from "still here" -- classified into one
// badge per room here, not server-side, so a same-day back-to-back
// turnover (one stay ending today, another starting today, same room)
// prefers 'departure': that's the one that actually changes today's
// cleaning round, same reasoning apps/web's own "genera da oggi" shortcut
// (listTodayCheckouts) has for surfacing checkouts first.
export async function listTodayStayBadges(client: SupabaseClient, propertyId: string): Promise<Map<string, StayBadge>> {
  const now = new Date()
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const end = new Date(start)
  end.setDate(end.getDate() + 1)

  const { data, error } = await client.rpc('housekeeping_staff_today_stays', {
    p_property_id: propertyId,
    p_start: start.toISOString(),
    p_end: end.toISOString(),
  })
  if (error) throw error

  const badges = new Map<string, StayBadge>()
  for (const row of (data ?? []) as { room_number: string; check_in_at: string; check_out_at: string }[]) {
    const checkOut = new Date(row.check_out_at)
    const isDeparture = checkOut >= start && checkOut < end
    if (isDeparture || !badges.has(row.room_number)) {
      badges.set(row.room_number, isDeparture ? 'departure' : 'staying')
    }
  }
  return badges
}

export async function getRoomTask(client: SupabaseClient, id: string): Promise<RoomTask> {
  const { data, error } = await client.from('housekeeping_room_tasks').select('*').eq('id', id).single()
  if (error) throw error
  return data as RoomTask
}

export function subscribeToRoomTasks(client: SupabaseClient, propertyId: string, onChange: () => void): () => void {
  const channel = client
    .channel(`staff-room-tasks-${propertyId}-${crypto.randomUUID()}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'housekeeping_room_tasks', filter: `property_id=eq.${propertyId}` }, onChange)
    .subscribe()
  return () => {
    client.removeChannel(channel)
  }
}

// "Presa in carico": claims the room for this staff member and moves it to
// in_progress, in one step -- the staff app's own transition that the admin
// Oggi board (apps/web) deliberately leaves out (a manager assigns rooms;
// claiming one is a staff action). Mirrors createMaintenanceTicket's
// assignMaintenanceTicket, which already does status+assignee together.
export async function claimRoomTask(client: SupabaseClient, id: string, staffId: string): Promise<void> {
  await mutateOneOrThrow(client, 'housekeeping_room_tasks', 'id', id, {
    status: 'in_progress',
    started_at: new Date().toISOString(),
    assigned_staff_id: staffId,
  })
}

export async function completeRoomTask(client: SupabaseClient, id: string): Promise<void> {
  await mutateOneOrThrow(client, 'housekeeping_room_tasks', 'id', id, {
    status: 'cleaned',
    completed_at: new Date().toISOString(),
  })
}

// Only a supervisor (role 'admin') should be able to do this -- enforced in
// the UI (RoomDetailScreen hides the control for 'operatore'), same
// "governante conferma" rule the mockup the user approved calls for.
export async function inspectRoomTask(client: SupabaseClient, id: string, inspectedBy: string): Promise<void> {
  await mutateOneOrThrow(client, 'housekeeping_room_tasks', 'id', id, {
    status: 'inspected',
    inspected_at: new Date().toISOString(),
    inspected_by: inspectedBy,
  })
}

export async function toggleRoomTaskChecklistItem(client: SupabaseClient, task: RoomTask, itemId: string, checked: boolean): Promise<void> {
  const next = checked
    ? Array.from(new Set([...task.checked_item_ids, itemId]))
    : task.checked_item_ids.filter((existing) => existing !== itemId)
  await mutateOneOrThrow(client, 'housekeeping_room_tasks', 'id', task.id, { checked_item_ids: next })
}

export async function updateRoomTaskNote(client: SupabaseClient, id: string, note: string): Promise<void> {
  await mutateOneOrThrow(client, 'housekeeping_room_tasks', 'id', id, { note })
}

export async function listChecklistItemsForTemplate(client: SupabaseClient, propertyId: string, templateId: string): Promise<ChecklistItem[]> {
  const { data, error } = await client
    .from('housekeeping_checklist_items')
    .select('*')
    .eq('property_id', propertyId)
    .eq('template_id', templateId)
    .order('sort_order')
  if (error) throw error
  return data as ChecklistItem[]
}

// ---------------------------------------------------------------------------
// Interventi (maintenance tickets)
// ---------------------------------------------------------------------------
export async function listOpenMaintenanceTickets(client: SupabaseClient, propertyId: string): Promise<MaintenanceTicket[]> {
  const { data, error } = await client
    .from('housekeeping_maintenance_tickets')
    .select('*')
    .eq('property_id', propertyId)
    .order('created_at', { ascending: false })
  if (error) throw error
  return data as MaintenanceTicket[]
}

export async function getMaintenanceTicket(client: SupabaseClient, id: string): Promise<MaintenanceTicket> {
  const { data, error } = await client.from('housekeeping_maintenance_tickets').select('*').eq('id', id).single()
  if (error) throw error
  return data as MaintenanceTicket
}

export function subscribeToMaintenanceTickets(client: SupabaseClient, propertyId: string, onChange: () => void): () => void {
  const channel = client
    .channel(`staff-maintenance-${propertyId}-${crypto.randomUUID()}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'housekeeping_maintenance_tickets', filter: `property_id=eq.${propertyId}` }, onChange)
    .subscribe()
  return () => {
    client.removeChannel(channel)
  }
}

// "Presa in carico" for a ticket: claims it (assigned_staff_id) and moves it
// to in_corso in one step, same as claimRoomTask.
export async function claimMaintenanceTicket(client: SupabaseClient, id: string, staffId: string): Promise<void> {
  await mutateOneOrThrow(client, 'housekeeping_maintenance_tickets', 'id', id, {
    status: 'in_corso',
    assigned_staff_id: staffId,
  })
}

export async function setMaintenanceTicketStatus(client: SupabaseClient, ticket: MaintenanceTicket, status: MaintenanceTicketStatus): Promise<void> {
  await mutateOneOrThrow(client, 'housekeeping_maintenance_tickets', 'id', ticket.id, {
    status,
    resolved_at: status === 'risolto' ? new Date().toISOString() : null,
  })
}

export async function setMaintenanceTicketPriority(client: SupabaseClient, id: string, priority: MaintenanceTicket['priority']): Promise<void> {
  await mutateOneOrThrow(client, 'housekeeping_maintenance_tickets', 'id', id, { priority })
}

export async function updateMaintenanceTicketNote(client: SupabaseClient, id: string, note: string): Promise<void> {
  await mutateOneOrThrow(client, 'housekeeping_maintenance_tickets', 'id', id, { note })
}

// ---------------------------------------------------------------------------
// Allegati -- same table/bucket/path convention as apps/web's own
// AttachmentsSection, now reachable by a staff session too (see this
// session's housekeeping_attachments_staff_access migration).
// ---------------------------------------------------------------------------
export async function listAttachments(client: SupabaseClient, propertyId: string, entityType: AttachmentEntityType, entityId: string): Promise<Attachment[]> {
  const { data, error } = await client
    .from('housekeeping_attachments')
    .select('*')
    .eq('property_id', propertyId)
    .eq('entity_type', entityType)
    .eq('entity_id', entityId)
    .order('created_at', { ascending: false })
  if (error) throw error
  return data as Attachment[]
}

export async function uploadAttachment(client: SupabaseClient, propertyId: string, entityType: AttachmentEntityType, entityId: string, file: File): Promise<Attachment> {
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
      created_by: null,
    })
    .select('*')
    .single()
  if (error) {
    await client.storage.from(ATTACHMENTS_BUCKET).remove([path])
    throw error
  }
  return data as Attachment
}

export async function getAttachmentUrl(client: SupabaseClient, attachment: Attachment): Promise<string> {
  const { data, error } = await client.storage.from(ATTACHMENTS_BUCKET).createSignedUrl(attachment.storage_path, 60)
  if (error) throw error
  return data.signedUrl
}
