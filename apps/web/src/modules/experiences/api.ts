import type { SupabaseClient } from '@supabase/supabase-js'
import type { Experience, ExperienceCategory, ExperienceReservationRequest } from './types'
import type { ServicePartnerUser, ServicePartnerWithContext } from '../dining/types'

// Untyped SupabaseClient, same escape hatch Dining's own api.ts uses: the
// shared Database type (core-sdk) doesn't know about this module's tables,
// and there's no reason it should -- Experiences lives entirely inside
// apps/web.

// Same guard as Dining's mutateOneOrThrow: a Supabase .update()/.delete()
// with no matching row (RLS silently filtered it out, or the id is simply
// wrong) returns `error: null` and an empty result, not an error -- every
// mutation below that isn't already a transactional RPC routes through
// this instead of a bare `if (error) throw error`.
async function mutateOneOrThrow(client: SupabaseClient, table: string, idColumn: string, idValue: string, op: 'update' | 'delete', changes: Record<string, unknown> = {}, guard?: { column: string; expected: unknown; conflictMessage: string }): Promise<void> {
  let query = op === 'update' ? client.from(table).update(changes).eq(idColumn, idValue) : client.from(table).delete().eq(idColumn, idValue)
  if (guard) query = query.eq(guard.column, guard.expected)
  const { data, error } = await query.select(idColumn)
  if (error) throw error
  if (!data || data.length === 0) {
    throw new Error(guard ? guard.conflictMessage : `${op} on ${table} affected no rows -- not found, or not permitted`)
  }
}

export async function listCategories(client: SupabaseClient, hotelId: string): Promise<ExperienceCategory[]> {
  const { data, error } = await client
    .from('experience_categories')
    .select('*')
    .eq('hotel_id', hotelId)
    .order('sort_order')
  if (error) throw error
  return data as ExperienceCategory[]
}

export async function createCategory(client: SupabaseClient, hotelId: string, name: string): Promise<void> {
  const { error } = await client.from('experience_categories').insert({ hotel_id: hotelId, name })
  if (error) throw error
}

export async function updateCategory(client: SupabaseClient, id: string, changes: Partial<Pick<ExperienceCategory, 'name' | 'active' | 'sort_order' | 'image_url' | 'name_i18n'>>): Promise<void> {
  await mutateOneOrThrow(client, 'experience_categories', 'id', id, 'update', changes)
}

export async function deleteCategory(client: SupabaseClient, id: string): Promise<void> {
  await mutateOneOrThrow(client, 'experience_categories', 'id', id, 'delete')
}

// Undo for deleteCategory -- re-inserts the exact row (same id) the caller
// captured just before deleting it.
export async function restoreCategory(client: SupabaseClient, category: ExperienceCategory): Promise<void> {
  const { error } = await client.from('experience_categories').insert(category)
  if (error) throw error
}

// Same reasoning as Dining's own subscribeToCategories: without it, another
// staff member's edit here only ever shows up on this session's next manual
// reload. The suffix makes every call's channel topic unique -- ExperiencesPage
// keeps every tab mounted at once (only hidden, never unmounted), so more
// than one subscriber to the same table at the same time is expected.
export function subscribeToCategories(client: SupabaseClient, hotelId: string, onChange: () => void): () => void {
  const channel = client
    .channel(`experiences-categories-${hotelId}-${crypto.randomUUID()}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'experience_categories', filter: `hotel_id=eq.${hotelId}` }, onChange)
    .subscribe()
  return () => {
    client.removeChannel(channel)
  }
}

export async function listExperiences(client: SupabaseClient, hotelId: string): Promise<Experience[]> {
  const { data, error } = await client
    .from('experiences')
    .select('*')
    .eq('hotel_id', hotelId)
    .order('sort_order')
  if (error) throw error
  return data as Experience[]
}

// image_url/name_i18n/description_i18n/price are excluded: like categories,
// a new experience saves its core fields first, then gets a photo,
// translations or a listino price through a separate edit
// (updateExperience) once it exists -- same reasoning as Dining's own
// category photo flow.
export type ExperienceInput = Omit<Experience, 'id' | 'hotel_id' | 'sort_order' | 'active' | 'created_at' | 'updated_at' | 'image_url' | 'name_i18n' | 'description_i18n' | 'price' | 'variants' | 'cancellation_terms' | 'commission_type' | 'commission_basis' | 'commission_rate'>

export async function createExperience(client: SupabaseClient, hotelId: string, input: ExperienceInput & Partial<Pick<Experience, 'variants' | 'cancellation_terms'>>): Promise<Experience> {
  const { data, error } = await client
    .from('experiences')
    .insert({ ...input, hotel_id: hotelId })
    .select('*')
    .single()
  if (error) throw error
  return data as Experience
}

export async function updateExperience(client: SupabaseClient, id: string, changes: Partial<ExperienceInput & Pick<Experience, 'variants' | 'cancellation_terms' | 'commission_type' | 'commission_basis' | 'commission_rate'> & { active: boolean; sort_order: number; partner_id: string | null; image_url: string | null; name_i18n: Record<string, string>; description_i18n: Record<string, string>; price: number | null }>): Promise<void> {
  await mutateOneOrThrow(client, 'experiences', 'id', id, 'update', changes)
}

export async function deleteExperience(client: SupabaseClient, id: string): Promise<void> {
  await mutateOneOrThrow(client, 'experiences', 'id', id, 'delete')
}

// Undo for deleteExperience -- no cascaded child tables exist yet for this
// module (no hours/photos the way Dining's restaurants has), so putting the
// row itself back is the whole undo.
export async function restoreExperience(client: SupabaseClient, experience: Experience): Promise<void> {
  const { error } = await client.from('experiences').insert(experience)
  if (error) throw error
}

export function subscribeToExperiences(client: SupabaseClient, hotelId: string, onChange: () => void): () => void {
  const channel = client
    .channel(`experiences-catalog-${hotelId}-${crypto.randomUUID()}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'experiences', filter: `hotel_id=eq.${hotelId}` }, onChange)
    .subscribe()
  return () => {
    client.removeChannel(channel)
  }
}

export async function listReservations(client: SupabaseClient, hotelId: string): Promise<ExperienceReservationRequest[]> {
  const { data, error } = await client
    .from('experience_reservation_requests')
    .select('*')
    .eq('hotel_id', hotelId)
    .order('reservation_date', { ascending: false })
    .order('reservation_time', { ascending: false })
  if (error) throw error
  return data as ExperienceReservationRequest[]
}

export function subscribeToReservations(client: SupabaseClient, hotelId: string, onChange: () => void): () => void {
  const channel = client
    .channel(`experiences-reservations-${hotelId}-${crypto.randomUUID()}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'experience_reservation_requests', filter: `hotel_id=eq.${hotelId}` }, onChange)
    .subscribe()
  return () => {
    client.removeChannel(channel)
  }
}

export interface CreateReservationInput {
  variant_id?: string | null
  experience_id: string
  room_number: string | null
  guest_name: string
  party_size: number
  reservation_date: string
  reservation_time: string
  booking_reference: string | null
  special_requests: string | null
  staff_notes: string | null
}

export async function createReservation(client: SupabaseClient, hotelId: string, createdBy: string | null, input: CreateReservationInput): Promise<{ id: string; updated_at: string }> {
  const { data, error } = await client.from('experience_reservation_requests').insert({
    ...input,
    hotel_id: hotelId,
    source: 'staff',
    created_by: createdBy,
  }).select('id, updated_at').single()
  if (error) throw error
  return data
}

// Plain field edits (notes, guest name, party size, date/time, booking
// reference, special requests) -- anything EXCEPT confirmation_status,
// which must go through confirmExperienceReservation below instead. Unlike
// Dining's own staff flow (a raw RLS-backed UPDATE straight on the table),
// Experiences has no staff-only status-change path at all: the RPC is the
// SAME one a linked partner uses, and it's the only place that enforces
// max_participants atomically -- a raw UPDATE of confirmation_status would
// bypass that capacity check entirely.
export async function updateReservationFields(
  client: SupabaseClient,
  id: string,
  changes: Partial<Omit<CreateReservationInput, 'experience_id'>> & Partial<Pick<ExperienceReservationRequest, 'assigned_department'>>,
): Promise<void> {
  await mutateOneOrThrow(client, 'experience_reservation_requests', 'id', id, 'update', changes)
}

export async function deleteReservation(client: SupabaseClient, id: string): Promise<void> {
  await mutateOneOrThrow(client, 'experience_reservation_requests', 'id', id, 'delete')
}

export async function restoreReservation(client: SupabaseClient, reservation: ExperienceReservationRequest): Promise<void> {
  const { error } = await client.from('experience_reservation_requests').insert(reservation)
  if (error) throw error
}

// confirm_experience_reservation: the one write that both staff and a
// linked partner use to decide a booking -- enforces max_participants
// atomically (pg_advisory_xact_lock pooled per experience_id+date+time) and
// the same optimistic "already decided" guard partner_respond_to_reservation
// uses. Raises 23514 (capacity_exceeded), 22023 (already_decided /
// reservation_not_found / invalid_status), or 42501 (insufficient_privilege)
// -- see readableExperiencesError for the user-facing mapping.
export async function confirmExperienceReservation(
  client: SupabaseClient,
  requestId: string,
  status: 'confirmed' | 'declined',
  note: string | null,
): Promise<ExperienceReservationRequest> {
  const { data, error } = await client.rpc('confirm_experience_reservation', {
    p_request_id: requestId,
    p_status: status,
    p_note: note,
  })
  if (error) throw error
  return data as ExperienceReservationRequest
}

// BookingDetailSlideOver's own "Stato" dropdown, for the two target values
// confirm_experience_reservation doesn't cover: reopening a decided
// reservation back to 'pending', or cancelling one outright. Both are
// capacity-neutral (max_participants only has to be enforced on the way
// *into* 'confirmed' -- that RPC above is still the only path there, and
// stays the only path for 'declined' too, so neither of those bypasses
// its already-decided guard). Same optimistic-concurrency guard shape as
// the RPC's own "already_decided" check.
export async function setReservationStatusDirect(client: SupabaseClient, id: string, status: 'pending' | 'cancelled', previousStatus: ExperienceReservationRequest['confirmation_status']): Promise<void> {
  await mutateOneOrThrow(client, 'experience_reservation_requests', 'id', id, 'update', { confirmation_status: status }, {
    column: 'confirmation_status', expected: previousStatus, conflictMessage: 'already_decided',
  })
}

// ReservationsTab's own "Completato" flag. Deliberately independent of
// confirmation_status -- a reservation can sit confirmed for days before
// the experience actually happens, so "completed" is its own timestamp,
// not a 5th confirmation_status value. Turning it on requires the
// reservation to currently be 'confirmed' (same DB check constraint that
// backstops this at the schema level); turning it off just clears the
// timestamp, no status guard needed since confirmation_status never
// changes here.
export async function setReservationCompleted(client: SupabaseClient, id: string, completed: boolean): Promise<void> {
  if (completed) {
    await mutateOneOrThrow(client, 'experience_reservation_requests', 'id', id, 'update', { completed_at: new Date().toISOString() }, {
      column: 'confirmation_status', expected: 'confirmed', conflictMessage: 'reservation_not_confirmed',
    })
  } else {
    await mutateOneOrThrow(client, 'experience_reservation_requests', 'id', id, 'update', { completed_at: null })
  }
}

// The three pricing fields ReservationsTab's own inline editor fills in one
// at a time (each input saves independently on blur), same shape as
// Specials' own updateOrderPricing.
export async function updateReservationPricing(client: SupabaseClient, id: string, changes: Partial<Pick<ExperienceReservationRequest, 'unit_price' | 'discount_amount' | 'surcharge_amount'>>): Promise<void> {
  await mutateOneOrThrow(client, 'experience_reservation_requests', 'id', id, 'update', changes)
}

// Experiences' own equivalent of Dining's listServicePartnersForHotel --
// every 'experience_operator'-kind service_partner globally (not just ones
// this hotel's own experiences already link to -- a partner org has to
// exist here BEFORE anyone can link it from an experience's own "Gestisci"
// panel, same reasoning as Transfer's listTaxiCompanies and Dining's own
// now-widened version of this same function), each annotated with which of
// THIS hotel's experiences (if any) link to it. restaurants there is
// hardcoded to the `restaurants` table, so this joins through
// `experiences` instead rather than forcing reuse of a function whose SQL
// is table-specific. Every other partner-account helper (listServicePartners,
// createServicePartner, setServicePartnerUserActive,
// createServicePartnerUserCredentials, inviteServicePartnerUser) is already
// generic across service_partners.kind and is imported straight from
// Dining's own api.ts rather than duplicated here.
export async function listServicePartnersForHotel(client: SupabaseClient, hotelId: string): Promise<ServicePartnerWithContext[]> {
  const [{ data: partnerRows, error: partnerError }, { data: experienceRows, error: experienceError }] = await Promise.all([
    client.from('service_partners').select('id, kind, name, notes').eq('kind', 'experience_operator').order('name'),
    client.from('experiences').select('name, partner_id').eq('hotel_id', hotelId).not('partner_id', 'is', null),
  ])
  if (partnerError) throw partnerError
  if (experienceError) throw experienceError

  const byPartnerId = new Map<string, ServicePartnerWithContext>()
  for (const partner of (partnerRows ?? []) as { id: string; kind: string; name: string; notes: string | null }[]) {
    byPartnerId.set(partner.id, { ...partner, restaurantNames: [], users: [] } as ServicePartnerWithContext)
  }
  for (const row of (experienceRows ?? []) as unknown as { name: string; partner_id: string }[]) {
    byPartnerId.get(row.partner_id)?.restaurantNames.push(row.name)
  }
  if (byPartnerId.size === 0) return []

  const { data: userRows, error: usersError } = await client
    .from('service_partner_users')
    .select('id, full_name, active, created_at, service_partner_id')
    .in('service_partner_id', [...byPartnerId.keys()])
    .order('created_at')
  if (usersError) throw usersError
  for (const user of (userRows ?? []) as unknown as (ServicePartnerUser & { service_partner_id: string })[]) {
    byPartnerId.get(user.service_partner_id)?.users.push(user)
  }

  return [...byPartnerId.values()].sort((a, b) => a.name.localeCompare(b.name, 'it'))
}
