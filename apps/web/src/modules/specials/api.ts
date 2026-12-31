import type { SupabaseClient } from '@supabase/supabase-js'
import type { Special, SpecialCategory, SpecialOrder, SpecialOrderStatus } from './types'

// Untyped SupabaseClient, same escape hatch Dining's/Experiences' own
// api.ts use: the shared Database type (core-sdk) doesn't know about this
// module's tables, and there's no reason it should.

// Same guard as Dining's/Experiences' own mutateOneOrThrow: a Supabase
// .update()/.delete() with no matching row (RLS silently filtered it out,
// or the id is simply wrong) returns `error: null` and an empty result,
// not an error. The optional guard mirrors Dining's own updateReservation:
// an extra .eq() on top of the id, so a concurrent change to the same row
// surfaces as a conflict rather than silently overwriting it.
async function mutateOneOrThrow(client: SupabaseClient, table: string, idColumn: string, idValue: string, op: 'update' | 'delete', changes: Record<string, unknown> = {}, guard?: { column: string; expected: unknown; conflictMessage: string }): Promise<void> {
  let query = op === 'update' ? client.from(table).update(changes).eq(idColumn, idValue) : client.from(table).delete().eq(idColumn, idValue)
  if (guard) query = query.eq(guard.column, guard.expected)
  const { data, error } = await query.select(idColumn)
  if (error) throw error
  if (!data || data.length === 0) {
    throw new Error(guard ? guard.conflictMessage : `${op} on ${table} affected no rows -- not found, or not permitted`)
  }
}

export async function listCategories(client: SupabaseClient, hotelId: string): Promise<SpecialCategory[]> {
  const { data, error } = await client
    .from('special_categories')
    .select('*')
    .eq('hotel_id', hotelId)
    .order('sort_order')
  if (error) throw error
  return data as SpecialCategory[]
}

export async function createCategory(client: SupabaseClient, hotelId: string, name: string): Promise<void> {
  const { error } = await client.from('special_categories').insert({ hotel_id: hotelId, name })
  if (error) throw error
}

export async function updateCategory(client: SupabaseClient, id: string, changes: Partial<Pick<SpecialCategory, 'name' | 'active' | 'sort_order' | 'image_url' | 'name_i18n'>>): Promise<void> {
  await mutateOneOrThrow(client, 'special_categories', 'id', id, 'update', changes)
}

export async function deleteCategory(client: SupabaseClient, id: string): Promise<void> {
  await mutateOneOrThrow(client, 'special_categories', 'id', id, 'delete')
}

export async function restoreCategory(client: SupabaseClient, category: SpecialCategory): Promise<void> {
  const { error } = await client.from('special_categories').insert(category)
  if (error) throw error
}

export function subscribeToCategories(client: SupabaseClient, hotelId: string, onChange: () => void): () => void {
  const channel = client
    .channel(`specials-categories-${hotelId}-${crypto.randomUUID()}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'special_categories', filter: `hotel_id=eq.${hotelId}` }, onChange)
    .subscribe()
  return () => {
    client.removeChannel(channel)
  }
}

export async function listSpecials(client: SupabaseClient, hotelId: string): Promise<Special[]> {
  const { data, error } = await client
    .from('specials')
    .select('*')
    .eq('hotel_id', hotelId)
    .order('sort_order')
  if (error) throw error
  return data as Special[]
}

// image_url/name_i18n/description_i18n/price are excluded: like categories,
// a new item saves its name first, then gets a photo, translations or a
// listino price through a separate edit (updateSpecial) once it exists --
// same reasoning as Dining's own category photo flow.
export type SpecialInput = Omit<Special, 'id' | 'hotel_id' | 'partner_id' | 'sort_order' | 'active' | 'created_at' | 'updated_at' | 'image_url' | 'name_i18n' | 'description_i18n' | 'price' | 'commission_type' | 'commission_basis' | 'commission_rate'>

export async function createSpecial(client: SupabaseClient, hotelId: string, input: SpecialInput): Promise<Special> {
  const { data, error } = await client
    .from('specials')
    .insert({ ...input, hotel_id: hotelId })
    .select('*')
    .single()
  if (error) throw error
  return data as Special
}

export async function updateSpecial(client: SupabaseClient, id: string, changes: Partial<SpecialInput & { partner_id: string | null; active: boolean; sort_order: number; image_url: string | null; name_i18n: Record<string, string>; description_i18n: Record<string, string>; price: number | null; commission_type: Special['commission_type']; commission_basis: Special['commission_basis']; commission_rate: Special['commission_rate'] }>): Promise<void> {
  await mutateOneOrThrow(client, 'specials', 'id', id, 'update', changes)
}

export async function deleteSpecial(client: SupabaseClient, id: string): Promise<void> {
  await mutateOneOrThrow(client, 'specials', 'id', id, 'delete')
}

export async function restoreSpecial(client: SupabaseClient, special: Special): Promise<void> {
  const { error } = await client.from('specials').insert(special)
  if (error) throw error
}

export function subscribeToSpecials(client: SupabaseClient, hotelId: string, onChange: () => void): () => void {
  const channel = client
    .channel(`specials-catalog-${hotelId}-${crypto.randomUUID()}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'specials', filter: `hotel_id=eq.${hotelId}` }, onChange)
    .subscribe()
  return () => {
    client.removeChannel(channel)
  }
}

export async function listOrders(client: SupabaseClient, hotelId: string): Promise<SpecialOrder[]> {
  const { data, error } = await client
    .from('special_orders')
    .select('*')
    .eq('hotel_id', hotelId)
    .order('created_at', { ascending: false })
  if (error) throw error
  return data as SpecialOrder[]
}

export function subscribeToOrders(client: SupabaseClient, hotelId: string, onChange: () => void): () => void {
  const channel = client
    .channel(`specials-orders-${hotelId}-${crypto.randomUUID()}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'special_orders', filter: `hotel_id=eq.${hotelId}` }, onChange)
    .subscribe()
  return () => {
    client.removeChannel(channel)
  }
}

export interface CreateOrderInput {
  special_id: string
  room_number: string | null
  booking_number: string | null
  guest_name: string
  quantity: number | null
  note: string | null
  requested_date: string | null
  requested_time: string | null
}

// Staff phone-in/in-person order -- source='staff', created_by left null
// (Experiences' own staff-created-reservation path does the same, since
// nothing downstream reads it yet).
export async function createOrder(client: SupabaseClient, hotelId: string, input: CreateOrderInput): Promise<void> {
  const { error } = await client.from('special_orders').insert({
    ...input,
    hotel_id: hotelId,
    source: 'staff',
  })
  if (error) throw error
}

// Plain field edits (quantity, note, staff_notes, guest name/room) --
// anything except `status`, which always goes through the three guarded
// transitions below.
export async function updateOrderFields(client: SupabaseClient, id: string, changes: Partial<Pick<SpecialOrder, 'guest_name' | 'room_number' | 'booking_number' | 'quantity' | 'note' | 'staff_notes' | 'requested_date' | 'requested_time' | 'assigned_department'>>): Promise<void> {
  await mutateOneOrThrow(client, 'special_orders', 'id', id, 'update', changes)
}

export async function deleteOrder(client: SupabaseClient, id: string): Promise<void> {
  await mutateOneOrThrow(client, 'special_orders', 'id', id, 'delete')
}

export async function restoreOrder(client: SupabaseClient, order: SpecialOrder): Promise<void> {
  const { error } = await client.from('special_orders').insert(order)
  if (error) throw error
}

// Unlike Experiences' confirm_experience_reservation, there is no RPC for
// these transitions: Specials has no capacity invariant to protect
// server-side, so claim/complete/cancel are plain RLS-backed UPDATEs,
// each guarded by an explicit WHERE on the expected current status (the
// same optimistic-concurrency shape Dining's own updateReservation uses).
// A guard mismatch (someone else already claimed/completed/cancelled it)
// affects zero rows and throws this same "not found, or not permitted"
// error via mutateOneOrThrow -- the caller should reload and show the
// real current state rather than retry blindly.
async function guardedStatusTransition(
  client: SupabaseClient,
  id: string,
  fromStatuses: SpecialOrderStatus[],
  changes: Record<string, unknown>,
): Promise<void> {
  const { data, error } = await client
    .from('special_orders')
    .update(changes)
    .eq('id', id)
    .in('status', fromStatuses)
    .select('id')
  if (error) throw error
  if (!data || data.length === 0) {
    throw new Error('update on special_orders affected no rows -- already handled by someone else, or not permitted')
  }
}

export async function claimOrder(client: SupabaseClient, id: string, acceptedBy: string | null): Promise<void> {
  await guardedStatusTransition(client, id, ['requested'], {
    status: 'in_progress',
    accepted_by: acceptedBy,
    accepted_at: new Date().toISOString(),
  })
}

export async function completeOrder(client: SupabaseClient, id: string): Promise<void> {
  await guardedStatusTransition(client, id, ['in_progress'], {
    status: 'completed',
    completed_at: new Date().toISOString(),
  })
}

export async function cancelOrder(client: SupabaseClient, id: string): Promise<void> {
  await guardedStatusTransition(client, id, ['requested', 'in_progress'], { status: 'cancelled' })
}

// OrdersTab's own "Completato" flag -- a direct toggle independent of the
// claim/complete/cancel funnel above, since staff should be able to mark an
// order done (or undo that) without first stepping it through
// "in lavorazione". Unchecking falls back to 'in_progress' rather than all
// the way to 'requested', since the order was in fact handled.
export async function setOrderCompleted(client: SupabaseClient, id: string, completed: boolean, previousStatus: SpecialOrderStatus, acceptedBy: string | null): Promise<void> {
  await setOrderStatus(client, id, completed ? 'completed' : 'in_progress', previousStatus, acceptedBy)
}

// The three pricing fields OrdersTab's own inline editor fills in one at a
// time (each input saves independently on blur) -- kept separate from
// updateOrderFields above since price isn't a "plain field edit" in the
// same sense (it has a dedicated UI, not the create/edit form).
export async function updateOrderPricing(client: SupabaseClient, id: string, changes: Partial<Pick<SpecialOrder, 'unit_price' | 'discount_amount' | 'surcharge_amount'>>): Promise<void> {
  await mutateOneOrThrow(client, 'special_orders', 'id', id, 'update', changes)
}

// OrderDetailSlideOver's own "Stato" dropdown -- direct, any-to-any status
// selection, same as Dining's own reservation-status Select (which has no
// server-side transition guard either, just the permission check every
// write here already goes through). Unlike the three forward-only helpers
// above (still used by OrdersTab's own quick-claim action), this takes the
// current status as an explicit optimistic-concurrency guard rather than
// a fixed fromStatuses list, and resets the timestamp columns a status no
// longer implies (e.g. going back to "requested" clears accepted_at/
// completed_at) so they never lie about what actually happened.
export async function setOrderStatus(client: SupabaseClient, id: string, status: SpecialOrderStatus, previousStatus: SpecialOrderStatus, acceptedBy: string | null): Promise<void> {
  const changes: Record<string, unknown> = { status }
  if (status === 'in_progress') {
    changes.accepted_by = acceptedBy
    changes.accepted_at = new Date().toISOString()
  } else if (status === 'completed') {
    changes.completed_at = new Date().toISOString()
  } else if (status === 'requested') {
    changes.accepted_by = null
    changes.accepted_at = null
    changes.completed_at = null
  }
  await mutateOneOrThrow(client, 'special_orders', 'id', id, 'update', changes, {
    column: 'status', expected: previousStatus, conflictMessage: 'order_status_conflict',
  })
}

export async function specialPartnerOptions(client: SupabaseClient, hotelId: string): Promise<{ id: string; name: string }[]> {
  const { data, error } = await client.rpc('special_partner_options', { p_hotel: hotelId })
  if (error) throw error
  return data ?? []
}
