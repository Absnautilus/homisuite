import type { SupabaseClient } from '@supabase/supabase-js'
import type { Attachment, AttachmentEntityType, ChecklistItem, Department, DirectMessage, DirectMessageCandidate, DirectMessageConversation, GuestRequest, HousekeepingDepartment, MaintenanceTicket, MaintenanceTicketEscalationReason, MaintenanceTicketStatus, RoomTask, StaffProfile, StaffProperty } from '@/lib/types'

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
    departments: ('housekeeping' | 'reception' | 'maintenance' | 'porter')[] | null
    hotel_id: string
    property_id: string
    property_name: string
    auth_user_id: string
  }
  return {
    profile: {
      id: row.staff_id,
      authUserId: row.auth_user_id,
      hotel_id: row.hotel_id,
      name: row.staff_name,
      role: row.staff_role,
      department: row.department,
      departments: row.departments ?? [],
    },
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

// housekeeping-ops UX proposal, phase 4: an optional, purely informational
// "zona" label a manager sets once per room (on the persistent Core rooms
// registry, scoped by hotel_id like guest_requests -- NOT on
// housekeeping_room_tasks' own per-day rows, which would mean re-typing it
// every day). Read-only here; home-screen.tsx groups today's rooms by this
// map when at least one room has a zone set, else keeps its existing
// floor-key grouping unchanged.
export async function listRoomZones(client: SupabaseClient, hotelId: string): Promise<Map<string, string>> {
  const { data, error } = await client.from('rooms').select('room_number, zone').eq('hotel_id', hotelId)
  if (error) throw error
  const zones = new Map<string, string>()
  for (const row of data as { room_number: string; zone: string | null }[]) {
    if (row.zone && row.zone.trim()) zones.set(row.room_number, row.zone.trim())
  }
  return zones
}

export type StayBadge = 'departure' | 'staying'

// StayBadgeInfo.night = which night of the stay today is (1 = check-in
// night), only set when badge === 'staying' -- the same classification
// apps/web's guest_set_do_not_disturb() computes server-side for its own
// stay_type/stay_night columns, computed here client-side instead from the
// same check_in_at this RPC already returns, so the checklist (below) can
// decide which recurring items are due today without a round trip through
// housekeeping_room_tasks' own (possibly stale, set-once-at-creation)
// stay_type/stay_night.
export interface StayBadgeInfo {
  badge: StayBadge
  night: number | null
}

function nightsSinceCheckIn(checkInIso: string, referenceDay: Date): number {
  const checkIn = new Date(checkInIso)
  const checkInDay = new Date(checkIn.getFullYear(), checkIn.getMonth(), checkIn.getDate())
  const diffDays = Math.round((referenceDay.getTime() - checkInDay.getTime()) / 86400000)
  return Math.max(1, diffDays + 1)
}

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
export async function listTodayStayBadges(client: SupabaseClient, propertyId: string): Promise<Map<string, StayBadgeInfo>> {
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

  const badges = new Map<string, StayBadgeInfo>()
  for (const row of (data ?? []) as { room_number: string; check_in_at: string; check_out_at: string }[]) {
    const checkOut = new Date(row.check_out_at)
    const isDeparture = checkOut >= start && checkOut < end
    if (isDeparture || !badges.has(row.room_number)) {
      badges.set(row.room_number, { badge: isDeparture ? 'departure' : 'staying', night: isDeparture ? null : nightsSinceCheckIn(row.check_in_at, start) })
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

export interface HelpRequestPayload {
  roomNumber: string
  staffName: string
}

// housekeeping-ops UX proposal, phase 1: "Serve aiuto" is deliberately not a
// new column -- it never changes task.assigned_staff_id, and a persisted
// row would need its own read model, RLS and cleanup for what is really a
// one-off "look over here" ping. Realtime Broadcast instead: an ephemeral
// pub/sub message on a channel scoped to the property, no table, no
// migration. A device that isn't subscribed at the moment it's sent just
// never learns of it -- same trade-off the sound alert elsewhere in this
// app already makes for a realtime-only signal.
//
// The topic name is fixed (not per-instance like subscribeToRoomTasks'
// random suffix above): sender and listeners must agree on the same topic
// to reach each other at all, since broadcast has no row for a mismatched
// listener to later poll.
function helpRequestTopic(propertyId: string): string {
  return `staff-help-${propertyId}`
}

export function subscribeToHelpRequests(client: SupabaseClient, propertyId: string, onHelp: (payload: HelpRequestPayload) => void): () => void {
  const channel = client
    .channel(helpRequestTopic(propertyId))
    .on('broadcast', { event: 'help' }, ({ payload }) => onHelp(payload as HelpRequestPayload))
    .subscribe()
  return () => {
    client.removeChannel(channel)
  }
}

// Shared by sendHelpRequest and sendRestockRequest below. Both broadcast on
// a FIXED topic (so other devices' long-lived listeners can hear them), and
// on a device that is itself listening on that same topic right now (e.g.
// this screen's own subscribeToRestockRequests), supabase-js's client.channel()
// returns that exact same, already-joined channel object rather than a new
// one -- re-subscribing an already-joined channel is a no-op that never
// invokes the callback. So: send directly on it when it's already joined,
// and only do the one-off subscribe-send-teardown dance (tearing the
// channel back down afterwards) when this is a fresh channel nothing else
// is holding open.
function sendBroadcast<T>(client: SupabaseClient, topic: string, event: string, payload: T): Promise<void> {
  const channel = client.channel(topic)
  if (channel.state === 'joined') {
    return channel.send({ type: 'broadcast', event, payload }).then(() => {})
  }
  return new Promise((resolve, reject) => {
    channel.subscribe((status) => {
      if (status === 'SUBSCRIBED') {
        channel
          .send({ type: 'broadcast', event, payload })
          .then(() => resolve())
          .catch((err) => reject(err))
          .finally(() => client.removeChannel(channel))
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
        client.removeChannel(channel)
        reject(new Error(`broadcast channel failed: ${status}`))
      }
    })
  })
}

export function sendHelpRequest(client: SupabaseClient, propertyId: string, payload: HelpRequestPayload): Promise<void> {
  return sendBroadcast(client, helpRequestTopic(propertyId), 'help', payload)
}

export interface LowStockItem {
  id: string
  name: string
}

export async function listLowStockItems(client: SupabaseClient, propertyId: string): Promise<LowStockItem[]> {
  const { data, error } = await client
    .from('housekeeping_inventory_items')
    .select('id, name, stock_quantity, reorder_threshold')
    .eq('property_id', propertyId)
    .order('name')
  if (error) throw error
  return (data as { id: string; name: string; stock_quantity: number; reorder_threshold: number }[])
    .filter((item) => item.stock_quantity <= item.reorder_threshold)
    .map((item) => ({ id: item.id, name: item.name }))
}

export function subscribeToInventoryItems(client: SupabaseClient, propertyId: string, onChange: () => void): () => void {
  const channel = client
    .channel(`staff-inventory-${propertyId}-${crypto.randomUUID()}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'housekeeping_inventory_items', filter: `property_id=eq.${propertyId}` }, onChange)
    .subscribe()
  return () => {
    client.removeChannel(channel)
  }
}

export interface RestockRequestPayload {
  itemName: string
  staffName: string
}

// housekeeping-ops UX proposal, phase 3: same ephemeral-broadcast idiom as
// sendHelpRequest -- no table, so stock_quantity is never touched by staff,
// only read. Received by any open home screen, admin's included.
function restockRequestTopic(propertyId: string): string {
  return `staff-restock-${propertyId}`
}

export function subscribeToRestockRequests(client: SupabaseClient, propertyId: string, onRestock: (payload: RestockRequestPayload) => void): () => void {
  const channel = client
    .channel(restockRequestTopic(propertyId))
    .on('broadcast', { event: 'restock' }, ({ payload }) => onRestock(payload as RestockRequestPayload))
    .subscribe()
  return () => {
    client.removeChannel(channel)
  }
}

export function sendRestockRequest(client: SupabaseClient, propertyId: string, payload: RestockRequestPayload): Promise<void> {
  return sendBroadcast(client, restockRequestTopic(propertyId), 'restock', payload)
}

// housekeeping-ops UX proposal, phase 5 REVISED -- "Camera pronta" and
// "frasi pronte tra reparti" first shipped as Realtime Broadcast (see git
// history), which only ever reaches another staff.homisuite tab. Reception
// never has a staff_profiles account, only app.homisuite/Core ones, so
// that version could never actually reach them -- the whole point of the
// feature. Rebuilt on a persisted, cross-app table (housekeeping_messages)
// instead: both apps read/write it under the same RLS
// (housekeeping_staff_property_access here, has_permission(...,
// 'housekeeping.view') on the Core side), postgres_changes crosses the
// app boundary for free (no topic to coordinate), and a DB trigger sends a
// native push via the same device_push_subscriptions/VAPID mechanism
// notify-request-event already uses for guest_requests -- so it reaches
// reception's phone/browser even with neither app's tab open.
export type HousekeepingMessageKind = 'free' | 'canned' | 'system'
export type HousekeepingMessagePhraseCode = 'room_ready' | 'running_late' | 'guest_needs_assistance' | 'escalated_external_company' | 'escalated_parts_needed'

export interface HousekeepingMessage {
  id: string
  room_number: string | null
  sender_profile_id: string
  sender_name: string
  sender_department: HousekeepingDepartment | null
  target_department: HousekeepingDepartment | null
  sender_department_id: string | null
  target_department_id: string | null
  body: string
  phrase_code: HousekeepingMessagePhraseCode | null
  kind: HousekeepingMessageKind
  created_at: string
}

interface SendHousekeepingMessageParams {
  propertyId: string
  senderProfileId: string
  senderName: string
  senderDepartment: HousekeepingDepartment | null
  targetDepartment: HousekeepingDepartment | null
  roomNumber?: string
  body: string
  phraseCode?: HousekeepingMessagePhraseCode
  kind: HousekeepingMessageKind
}

export async function sendHousekeepingMessage(client: SupabaseClient, params: SendHousekeepingMessageParams): Promise<void> {
  const { error } = await client.from('housekeeping_messages').insert({
    property_id: params.propertyId,
    room_number: params.roomNumber ?? null,
    sender_profile_id: params.senderProfileId,
    sender_name: params.senderName,
    sender_department: params.senderDepartment,
    target_department: params.targetDepartment,
    body: params.body,
    phrase_code: params.phraseCode ?? null,
    kind: params.kind,
  })
  if (error) throw error
}

// One subscription per property covers every message (room-ready,
// department-targeted, and "a tutti"); home-screen.tsx itself narrows to
// what this device should actually alert on (own department, broadcast,
// or everything for an admin).
export function subscribeToHousekeepingMessages(client: SupabaseClient, propertyId: string, onMessage: (message: HousekeepingMessage) => void): () => void {
  const channel = client
    .channel(`housekeeping-messages-${propertyId}-${crypto.randomUUID()}`)
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'housekeeping_messages', filter: `property_id=eq.${propertyId}` }, (payload) => onMessage(payload.new as HousekeepingMessage))
    .subscribe()
  return () => {
    client.removeChannel(channel)
  }
}

// ---------------------------------------------------------------------------
// Messaggi -- standalone module (channels + direct messages). Channels
// reuse housekeeping_messages (above) via the new *_department_id columns;
// a PIN account's own reparti live in staff_profile_departments, keyed by
// staff_profiles.id (staff.profile.id), not the auth user id. Direct
// messages are brand new -- see 20261228110000_housekeeping_messaging_hub
// _schema.sql.
// ---------------------------------------------------------------------------
export async function listMyChannels(client: SupabaseClient, staffProfileId: string): Promise<Department[]> {
  const { data: links, error: linksError } = await client
    .from('staff_profile_departments')
    .select('department_id')
    .eq('staff_profile_id', staffProfileId)
  if (linksError) throw linksError
  const ids = (links ?? []).map((row) => row.department_id as string)
  if (ids.length === 0) return []
  const { data, error } = await client.from('departments').select('id, name, legacy_key, active').in('id', ids)
  if (error) throw error
  return ((data ?? []) as (Department & { active: boolean })[]).filter((dept) => dept.active)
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
  params: { propertyId: string; senderProfileId: string; senderName: string; departmentId: string | null; body: string },
): Promise<void> {
  const { error } = await client.from('housekeeping_messages').insert({
    property_id: params.propertyId,
    sender_profile_id: params.senderProfileId,
    sender_name: params.senderName,
    sender_department_id: params.departmentId,
    target_department_id: params.departmentId,
    body: params.body,
    kind: 'free',
  })
  if (error) throw error
}

export async function listDirectMessageCandidates(client: SupabaseClient, propertyId: string): Promise<DirectMessageCandidate[]> {
  const { data, error } = await client.rpc('direct_message_candidates', { p_property_id: propertyId })
  if (error) throw error
  return (data ?? []) as DirectMessageCandidate[]
}

export async function listDirectMessageConversations(client: SupabaseClient, propertyId: string): Promise<DirectMessageConversation[]> {
  const { data, error } = await client.rpc('direct_message_conversations', { p_property_id: propertyId })
  if (error) throw error
  return (data ?? []) as DirectMessageConversation[]
}

export async function listDirectMessagesWith(client: SupabaseClient, propertyId: string, myId: string, otherPersonId: string, limit = 200): Promise<DirectMessage[]> {
  const { data, error } = await client
    .from('direct_messages')
    .select('*')
    .eq('property_id', propertyId)
    .or(`and(sender_id.eq.${myId},recipient_id.eq.${otherPersonId}),and(sender_id.eq.${otherPersonId},recipient_id.eq.${myId})`)
    .order('created_at', { ascending: true })
    .limit(limit)
  if (error) throw error
  return (data ?? []) as DirectMessage[]
}

export async function sendDirectMessage(client: SupabaseClient, params: { propertyId: string; senderId: string; recipientId: string; body: string }): Promise<void> {
  const { error } = await client.from('direct_messages').insert({
    property_id: params.propertyId,
    sender_id: params.senderId,
    recipient_id: params.recipientId,
    body: params.body,
  })
  if (error) throw error
}

export async function markDirectMessagesRead(client: SupabaseClient, myId: string, otherPersonId: string): Promise<void> {
  const { error } = await client
    .from('direct_messages')
    .update({ read_at: new Date().toISOString() })
    .eq('sender_id', otherPersonId)
    .eq('recipient_id', myId)
    .is('read_at', null)
  if (error) throw error
}

export function subscribeToDirectMessages(client: SupabaseClient, propertyId: string, onMessage: (message: DirectMessage) => void): () => void {
  const channel = client
    .channel(`direct-messages-${propertyId}-${crypto.randomUUID()}`)
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'direct_messages', filter: `property_id=eq.${propertyId}` }, (payload) => onMessage(payload.new as DirectMessage))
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

// "Scala la richiesta a un secondo livello": the maintenance operator can't
// resolve the ticket alone -- an outside company has to come in, or parts
// need ordering first. Sits alongside 'in_corso', not a terminal state: the
// ticket still goes straight to 'risolto' once the blocker clears. Also
// sends a housekeeping_messages row targeted at nobody in particular ('a
// tutti') so any admin/manager (now reachable via the admin-inclusive
// housekeeping_message_recipient_profiles branch) gets pushed, since they're
// the ones who'd call the external company or place the parts order.
const ESCALATION_PHRASE_CODE: Record<MaintenanceTicketEscalationReason, HousekeepingMessagePhraseCode> = {
  azienda_esterna: 'escalated_external_company',
  componentistica: 'escalated_parts_needed',
}

interface EscalateMaintenanceTicketSender {
  propertyId: string
  profileId: string
  name: string
  department: HousekeepingDepartment | null
}

export async function escalateMaintenanceTicket(client: SupabaseClient, ticket: MaintenanceTicket, reason: MaintenanceTicketEscalationReason, detail: string, nextStep: string, sender: EscalateMaintenanceTicketSender): Promise<void> {
  await mutateOneOrThrow(client, 'housekeeping_maintenance_tickets', 'id', ticket.id, {
    status: 'scalato',
    escalation_reason: reason,
    escalation_detail: detail,
    escalation_next_step: nextStep,
    escalated_at: new Date().toISOString(),
  })
  const roomLabel = ticket.room_number ? `camera ${ticket.room_number}` : ticket.area ?? 'una zona comune'
  const reasonText = reason === 'azienda_esterna' ? "serve un'azienda esterna" : 'servono dei pezzi di ricambio'
  const body = `Intervento scalato: ${reasonText} per ${roomLabel} (${ticket.title}). Motivo: ${detail}. Prossimo passo: ${nextStep}`
  await sendHousekeepingMessage(client, {
    propertyId: sender.propertyId,
    senderProfileId: sender.profileId,
    senderName: sender.name,
    senderDepartment: sender.department,
    targetDepartment: null,
    roomNumber: ticket.room_number ?? undefined,
    body,
    phraseCode: ESCALATION_PHRASE_CODE[reason],
    kind: 'system',
  })
}

export async function setMaintenanceTicketPriority(client: SupabaseClient, id: string, priority: MaintenanceTicket['priority']): Promise<void> {
  await mutateOneOrThrow(client, 'housekeeping_maintenance_tickets', 'id', id, { priority })
}

export async function updateMaintenanceTicketNote(client: SupabaseClient, id: string, note: string): Promise<void> {
  await mutateOneOrThrow(client, 'housekeeping_maintenance_tickets', 'id', id, { note })
}

// housekeeping-ops UX proposal, phase 2: a quick report, not a full ticket
// form -- one line of text, room pre-filled from the task the staff member
// is already looking at. Always 'segnalato'/'bassa': the manager re-triages
// from there (raises priority, assigns it) same as any other ticket.
export async function reportMaintenanceIssue(client: SupabaseClient, propertyId: string, roomNumber: string, title: string, originRoomTaskId: string): Promise<string> {
  const { data, error } = await client
    .from('housekeeping_maintenance_tickets')
    .insert({ property_id: propertyId, room_number: roomNumber, title, status: 'segnalato', priority: 'bassa', origin_room_task_id: originRoomTaskId })
    .select('id')
    .single()
  if (error) throw error
  return (data as { id: string }).id
}

// ---------------------------------------------------------------------------
// Richieste (guest_requests) -- the ad-hoc requests a guest submits from
// the Guest app's own Room Request module ("bring me towels", "my AC is
// broken"), a different table from housekeeping_room_tasks/
// housekeeping_maintenance_tickets above: those are this app's own
// internal checklist/ticket lists, this is the live queue of what guests
// actually asked for. Scoped by hotel_id (the legacy table's own key, not
// Core's property_id), and department-filtered entirely server-side via
// RLS's current_staff_department() -- no client-side filtering needed.
// ---------------------------------------------------------------------------
const GUEST_REQUEST_SELECT = '*, request_types(name, name_i18n)'

function mapGuestRequestRow(row: Record<string, unknown>): GuestRequest {
  const requestType = row.request_types as { name?: string; name_i18n?: Record<string, string> | null } | null
  return {
    id: row.id as string,
    room_number: row.room_number as string,
    quantity: (row.quantity as number | null) ?? null,
    note: (row.note as string | null) ?? null,
    urgent: Boolean(row.urgent),
    status: row.status as GuestRequest['status'],
    created_at: row.created_at as string,
    accepted_at: (row.accepted_at as string | null) ?? null,
    completed_at: (row.completed_at as string | null) ?? null,
    rejected_by: (row.rejected_by as string | null) ?? null,
    request_type_name: requestType?.name ?? '',
    request_type_name_i18n: requestType?.name_i18n ?? null,
  }
}

export async function fetchRequestQueue(client: SupabaseClient, hotelId: string): Promise<GuestRequest[]> {
  const { data, error } = await client
    .from('guest_requests')
    .select(GUEST_REQUEST_SELECT)
    .eq('hotel_id', hotelId)
    .is('archived_at', null)
    .order('priority')
  if (error) throw error
  return (data ?? []).map((row) => mapGuestRequestRow(row as Record<string, unknown>))
}

export function subscribeToRequestQueue(client: SupabaseClient, hotelId: string, onChange: () => void): () => void {
  const channel = client
    .channel(`staff-requests-${hotelId}-${crypto.randomUUID()}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'guest_requests', filter: `hotel_id=eq.${hotelId}` }, onChange)
    .subscribe()
  return () => {
    client.removeChannel(channel)
  }
}

// Scoped to status='requested' so two staff members tapping "prendi in
// carico" on the same request can't both succeed: whoever loses that race
// updates 0 rows, reported as success with an empty result, not an error --
// the boolean return is what lets the caller tell a real claim apart from
// a lost race (see modules/housekeeping's own claimRequest, same shape).
export async function claimGuestRequest(client: SupabaseClient, id: string, staffId: string): Promise<boolean> {
  const { data, error } = await client
    .from('guest_requests')
    .update({ status: 'in_progress', accepted_by: staffId, accepted_at: new Date().toISOString() })
    .eq('id', id)
    .eq('status', 'requested')
    .is('rejected_at', null)
    .select('id')
  if (error) throw error
  return (data?.length ?? 0) > 0
}

export async function completeGuestRequest(client: SupabaseClient, id: string): Promise<void> {
  await mutateOneOrThrow(client, 'guest_requests', 'id', id, { status: 'completed', completed_at: new Date().toISOString() })
}

// Rejecting a brand-new, still-unclaimed request deliberately leaves
// status untouched (still 'requested'): it only stamps who rejected it and
// when, so it keeps rendering in "Nuove" instead of jumping to
// "Completate" indistinguishable from a real completion -- same contract
// as modules/housekeeping's own rejectRequest/unrejectRequest.
export async function rejectGuestRequest(client: SupabaseClient, id: string, staffId: string): Promise<void> {
  await mutateOneOrThrow(client, 'guest_requests', 'id', id, { rejected_by: staffId, rejected_at: new Date().toISOString() })
}

export async function unrejectGuestRequest(client: SupabaseClient, id: string): Promise<void> {
  await mutateOneOrThrow(client, 'guest_requests', 'id', id, { rejected_by: null, rejected_at: null })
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
