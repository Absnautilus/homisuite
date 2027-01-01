import type { SupabaseClient } from '@supabase/supabase-js'
import type { Transfer, TransferCommissionBasis, TransferCommissionType, TransferDriverSummary, TransferPriceTiers, TransferRequest, TransferRoute, TransferStatus } from './types'

// Untyped SupabaseClient, same escape hatch Dining's/Experiences'/Specials'
// own api.ts use: the shared Database type (core-sdk) doesn't know about
// this module's tables, and there's no reason it should.

// Same guard as every other module's own mutateOneOrThrow: a Supabase
// .update()/.delete() with no matching row (RLS silently filtered it out,
// or the id is simply wrong) returns `error: null` and an empty result,
// not an error. The optional guard mirrors Specials'/Experiences' own
// mutateOneOrThrow: an extra .eq() on top of the id, so a concurrent
// change to the same row surfaces as a conflict rather than silently
// overwriting it.
async function mutateOneOrThrow(client: SupabaseClient, table: string, idColumn: string, idValue: string, op: 'update' | 'delete', changes: Record<string, unknown> = {}, guard?: { column: string; expected: unknown; conflictMessage: string }): Promise<void> {
  let query = op === 'update' ? client.from(table).update(changes).eq(idColumn, idValue) : client.from(table).delete().eq(idColumn, idValue)
  if (guard) query = query.eq(guard.column, guard.expected)
  const { data, error } = await query.select(idColumn)
  if (error) throw error
  if (!data || data.length === 0) {
    throw new Error(guard ? guard.conflictMessage : `${op} on ${table} affected no rows -- not found, or not permitted`)
  }
}

// ---------------------------------------------------------------------------
// transfer_routes
// ---------------------------------------------------------------------------

export async function listRoutes(client: SupabaseClient, hotelId: string): Promise<TransferRoute[]> {
  const { data, error } = await client
    .from('transfer_routes')
    .select('*')
    .eq('hotel_id', hotelId)
    .order('sort_order')
  if (error) throw error
  return data as TransferRoute[]
}

export type RouteInput = Omit<TransferRoute, 'id' | 'hotel_id' | 'active' | 'sort_order' | 'created_at' | 'updated_at'>

export async function createRoute(client: SupabaseClient, hotelId: string, input: RouteInput): Promise<TransferRoute> {
  const { data, error } = await client
    .from('transfer_routes')
    .insert({ ...input, hotel_id: hotelId })
    .select('*')
    .single()
  if (error) throw error
  return data as TransferRoute
}

export async function updateRoute(client: SupabaseClient, id: string, changes: Partial<RouteInput & { active: boolean; sort_order: number }>): Promise<void> {
  await mutateOneOrThrow(client, 'transfer_routes', 'id', id, 'update', changes)
}

export async function deleteRoute(client: SupabaseClient, id: string): Promise<void> {
  await mutateOneOrThrow(client, 'transfer_routes', 'id', id, 'delete')
}

export async function restoreRoute(client: SupabaseClient, route: TransferRoute): Promise<void> {
  const { error } = await client.from('transfer_routes').insert(route)
  if (error) throw error
}

export function subscribeToRoutes(client: SupabaseClient, hotelId: string, onChange: () => void): () => void {
  const channel = client
    .channel(`transfers-routes-${hotelId}-${crypto.randomUUID()}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'transfer_routes', filter: `hotel_id=eq.${hotelId}` }, onChange)
    .subscribe()
  return () => {
    client.removeChannel(channel)
  }
}

export const EMPTY_PRICE_TIERS: TransferPriceTiers = { day: {}, night: {} }

// ---------------------------------------------------------------------------
// transfer_requests -- pending guest requests awaiting hotel review.
// ---------------------------------------------------------------------------

export async function listRequests(client: SupabaseClient, hotelId: string): Promise<TransferRequest[]> {
  const { data, error } = await client
    .from('transfer_requests')
    .select('*')
    .eq('hotel_id', hotelId)
    .order('transfer_date')
    .order('transfer_time')
  if (error) throw error
  return data as TransferRequest[]
}

// create_transfer_request_staff: lets staff log a phone/in-person booking
// themselves, same validation/quote logic as the guest-facing RPC
// (create_transfer_request) but transfers.view-checked instead of a
// public hotel_slug lookup. Left pending the same Richieste queue a guest
// request lands in -- matches Experiences' own staff-created-reservation
// behavior (still needs its own confirm step).
export interface StaffRequestInput {
  guest_first_name: string
  guest_last_name: string
  guest_email: string | null
  guest_phone: string | null
  room_number: string | null
  booking_number: string | null
  stay_id: string | null
  pax: number
  bags_personal: number
  bags_cabin: number
  bags_standard: number
  bags_large: number
  transfer_date: string
  transfer_time: string
  direction: 'arrival' | 'departure'
  route_from: string
  route_to: string
  route_id: string | null
  arrival_mode: string | null
  estimated_arrival_time: string | null
  flight_or_train_number: string | null
  flight_or_train_origin: string | null
  notes: string | null
}

export async function createRequestStaff(client: SupabaseClient, hotelId: string, input: StaffRequestInput): Promise<TransferRequest> {
  const { data, error } = await client.rpc('create_transfer_request_staff', {
    p_hotel_id: hotelId,
    p_guest_first_name: input.guest_first_name,
    p_guest_last_name: input.guest_last_name,
    p_pax: input.pax,
    p_transfer_date: input.transfer_date,
    p_transfer_time: input.transfer_time,
    p_direction: input.direction,
    p_route_from: input.route_from,
    p_route_to: input.route_to,
    p_guest_email: input.guest_email,
    p_guest_phone: input.guest_phone,
    p_room_number: input.room_number,
    p_booking_number: input.booking_number,
    p_bags_personal: input.bags_personal,
    p_bags_cabin: input.bags_cabin,
    p_bags_standard: input.bags_standard,
    p_bags_large: input.bags_large,
    p_route_id: input.route_id,
    p_arrival_mode: input.arrival_mode,
    p_estimated_arrival_time: input.estimated_arrival_time,
    p_flight_or_train_number: input.flight_or_train_number,
    p_flight_or_train_origin: input.flight_or_train_origin,
    p_notes: input.notes,
    p_stay_id: input.stay_id,
  })
  if (error) throw error
  return data as TransferRequest
}

export function subscribeToRequests(client: SupabaseClient, hotelId: string, onChange: () => void): () => void {
  const channel = client
    .channel(`transfers-requests-${hotelId}-${crypto.randomUUID()}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'transfer_requests', filter: `hotel_id=eq.${hotelId}` }, onChange)
    .subscribe()
  return () => {
    client.removeChannel(channel)
  }
}

// accept_transfer_request: the one multi-table transition (request ->
// transfer, also stamping the hotel's primary taxi company onto it) --
// same reasoning as Experiences' confirm_experience_reservation, this
// needs the RPC's atomic guard rather than a plain client-side UPDATE.
export async function acceptRequest(client: SupabaseClient, requestId: string): Promise<Transfer> {
  const { data, error } = await client.rpc('accept_transfer_request', { p_request_id: requestId })
  if (error) throw error
  return data as Transfer
}

// Single-table status change, same guarded-UPDATE shape Specials' own
// claim/complete/cancelOrder use -- no RPC needed since nothing downstream
// is created on rejection.
async function guardedRequestTransition(client: SupabaseClient, id: string, fromStatuses: string[], changes: Record<string, unknown>): Promise<void> {
  const { data, error } = await client
    .from('transfer_requests')
    .update(changes)
    .eq('id', id)
    .in('status', fromStatuses)
    .select('id')
  if (error) throw error
  if (!data || data.length === 0) {
    throw new Error('update on transfer_requests affected no rows -- already handled by someone else, or not permitted')
  }
}

export async function rejectRequest(client: SupabaseClient, id: string, reviewedBy: string | null, reason: string | null): Promise<void> {
  await guardedRequestTransition(client, id, ['pending'], {
    status: 'rejected',
    reviewed_at: new Date().toISOString(),
    reviewed_by: reviewedBy,
    rejection_reason: reason,
  })
}

// Editable while a request is still pending -- the guest/contact and
// transfer-logistics fields a staff member can fix up before deciding on
// it (same scope CreateRequestModal itself collects). Status/review
// fields go through accept/rejectRequest instead, never through here.
export type RequestFieldsInput = Partial<Pick<TransferRequest,
  'guest_first_name' | 'guest_last_name' | 'guest_email' | 'guest_phone' |
  'room_number' | 'booking_number' | 'stay_id' | 'pax' | 'bags_standard' |
  'transfer_date' | 'transfer_time' | 'notes' |
  'flight_or_train_number' | 'flight_or_train_origin' | 'assigned_department'
>>

export async function updateRequestFields(client: SupabaseClient, id: string, changes: RequestFieldsInput): Promise<void> {
  await mutateOneOrThrow(client, 'transfer_requests', 'id', id, 'update', changes)
}

// Plain delete+restore, same shape as Experiences' deleteReservation/
// restoreReservation -- only ever called on a 'pending' or 'rejected'
// request (RequestDetailSlideOver itself gates this): an 'accepted' one
// has already spawned a transfers row referencing it (transfers.request_id,
// no ON DELETE clause), so deleting it would just throw a FK violation.
export async function deleteRequest(client: SupabaseClient, id: string): Promise<void> {
  await mutateOneOrThrow(client, 'transfer_requests', 'id', id, 'delete')
}

// is_night_service is `generated always as ... stored` on this table --
// Postgres rejects an explicit value for it, so it must be stripped from
// the row before reinserting (unlike Experiences'/Specials' own restore
// functions, which have no generated column to worry about).
export async function restoreRequest(client: SupabaseClient, request: TransferRequest): Promise<void> {
  const row: Partial<TransferRequest> = { ...request }
  delete row.is_night_service
  const { error } = await client.from('transfer_requests').insert(row)
  if (error) throw error
}

// ---------------------------------------------------------------------------
// transfers -- confirmed bookings (post-acceptance).
// ---------------------------------------------------------------------------

interface RouteCommission {
  commission_type: TransferCommissionType | null
  commission_basis: TransferCommissionBasis | null
  commission_rate: number | null
}

export interface TransferRow extends Transfer {
  driver: TransferDriverSummary | null
  taxi_company_name: string | null
  // How the taxi company incasses online prepayment -- lets the staff UI
  // tell apart "normal, waiting on an external link to be confirmed" from
  // "should have arrived automatically via Stripe Connect".
  taxi_company_payment_mode: 'cash_only' | 'stripe_connect' | 'external_link' | null
  // The transfer's own route commission override, if it had one and still
  // has a route_id -- null when there's no route (a request accepted
  // before a catalog existed) or the route carries no override, in which
  // case the hotel-wide accordo commerciale (service_partner_terms) is
  // the only source estimateCommission has to fall back on.
  route_commission: RouteCommission | null
  // The route's own typical trip duration, if it still has one -- the only
  // input estimateEtaMinutes (./eta.ts) has to work with; null for the same
  // reasons route_commission above can be null.
  route_duration_minutes: number | null
}

export async function listTransfers(client: SupabaseClient, hotelId: string): Promise<TransferRow[]> {
  const { data, error } = await client
    .from('transfers')
    .select('*, driver:transfer_drivers(id, name, phone, vehicle_info, last_lat, last_lng, last_location_at), taxi_company:service_partners(name, payment_mode), route_commission:transfer_routes(commission_type, commission_basis, commission_rate), route_duration:transfer_routes(duration_minutes)')
    .eq('hotel_id', hotelId)
    .order('transfer_date', { ascending: false })
    .order('transfer_time', { ascending: false })
  if (error) throw error
  return (data ?? []).map((row: Record<string, unknown>) => ({
    ...row,
    taxi_company_name: (row.taxi_company as { name: string } | null)?.name ?? null,
    taxi_company_payment_mode: (row.taxi_company as { payment_mode: TransferRow['taxi_company_payment_mode'] } | null)?.payment_mode ?? null,
    route_duration_minutes: (row.route_duration as { duration_minutes: number | null } | null)?.duration_minutes ?? null,
  })) as unknown as TransferRow[]
}

// The hotel-wide accordo commerciale for every taxi company referenced by
// the current transfer list -- a single batched read (one row per
// distinct taxi_company_id) rather than one query per transfer, used as
// estimateCommission's fallback when a transfer's own route carries no
// override.
export interface GenericCommissionTerms {
  commission_type: TransferCommissionType
  commission_basis: TransferCommissionBasis
  commission_rate: number | null
}

export async function listGenericTermsByTaxiCompany(client: SupabaseClient, hotelId: string, taxiCompanyIds: string[]): Promise<Map<string, GenericCommissionTerms>> {
  const ids = [...new Set(taxiCompanyIds)]
  if (ids.length === 0) return new Map()
  const { data, error } = await client
    .from('service_partner_terms')
    .select('service_partner_id, commission_type, commission_basis, commission_rate')
    .eq('hotel_id', hotelId)
    .in('service_partner_id', ids)
  if (error) throw error
  const map = new Map<string, GenericCommissionTerms>()
  for (const row of (data ?? []) as { service_partner_id: string; commission_type: TransferCommissionType; commission_basis: TransferCommissionBasis; commission_rate: number | null }[]) {
    map.set(row.service_partner_id, { commission_type: row.commission_type, commission_basis: row.commission_basis, commission_rate: row.commission_rate })
  }
  return map
}

// Lightweight, explicitly-an-estimate commission figure for a completed
// transfer -- not a formal accounting report (none exists anywhere in the
// app today, see Dining's own commission_rate, which is stored but never
// computed/displayed either). A route's own override wins over the
// hotel-wide accordo commerciale; commission_basis is accepted for shape
// parity with Dining's service_partner_terms but doesn't change the
// formula here -- a transfer's price already covers the whole vehicle for
// its pax band, so there's no separate "per guest" base to multiply.
export function estimateCommission(transfer: Pick<Transfer, 'status' | 'price'>, routeCommission: RouteCommission | null, fallback: GenericCommissionTerms | null): number | null {
  if (transfer.status !== 'completed' || transfer.price == null) return null
  const type = routeCommission?.commission_type ?? fallback?.commission_type ?? null
  const rate = routeCommission?.commission_rate ?? fallback?.commission_rate ?? null
  if (!type || rate == null) return null
  return type === 'fixed_amount' ? rate : (transfer.price * rate) / 100
}

export function subscribeToTransfers(client: SupabaseClient, hotelId: string, onChange: () => void): () => void {
  const channel = client
    .channel(`transfers-list-${hotelId}-${crypto.randomUUID()}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'transfers', filter: `hotel_id=eq.${hotelId}` }, onChange)
    .subscribe()
  return () => {
    client.removeChannel(channel)
  }
}

// Plain field edits -- guest/contact and transfer-logistics fields, same
// scope RequestDetailSlideOver offers on the still-pending request this row
// was created from (acceptance copies them in once; from then on this is
// the live record, so this is the only place left to fix a typo'd flight
// number or a room change). The lifecycle fields (status, driver_id, trip
// timestamps) are all owned by the taxi company's own partner-side RPCs
// (partner_respond_to_transfer, partner_assign_driver,
// partner_update_trip_status) and deliberately not editable here;
// cancellation has no RPC yet either (see this step's own scope notes) so
// it isn't exposed in this UI.
export type TransferFieldsInput = Partial<Pick<Transfer,
  'guest_first_name' | 'guest_last_name' | 'guest_email' | 'guest_phone' |
  'room_number' | 'booking_number' | 'stay_id' | 'pax' | 'bags_standard' |
  'transfer_date' | 'transfer_time' | 'notes' |
  'flight_or_train_number' | 'flight_or_train_origin'
>>

export async function updateTransferFields(client: SupabaseClient, id: string, changes: TransferFieldsInput): Promise<void> {
  await mutateOneOrThrow(client, 'transfers', 'id', id, 'update', changes)
}

// TransfersTab's own "Completato" flag -- a staff-side override on top of
// the partner-owned lifecycle (partner_respond_to_transfer,
// partner_assign_driver, partner_update_trip_status): those RPCs are the
// normal path from the taxi company's own side, but staff need a way to
// mark a transfer done (or undo that) directly, e.g. when the driver app
// was never used for this particular trip. Mirrors
// partner_update_trip_status's own trip_completed_at bookkeeping rather
// than just flipping the status column, so a force-completed transfer
// looks the same to estimateCommission and anything else that reads trip
// timestamps. Unchecking falls back to 'in_progress' (the trip did start),
// not all the way back to 'assigned'.
export async function setTransferCompleted(client: SupabaseClient, id: string, completed: boolean, previousStatus: TransferStatus): Promise<void> {
  if (completed) {
    await mutateOneOrThrow(client, 'transfers', 'id', id, 'update', { status: 'completed', trip_completed_at: new Date().toISOString() }, {
      column: 'status', expected: previousStatus, conflictMessage: 'transfer_status_conflict',
    })
  } else {
    await mutateOneOrThrow(client, 'transfers', 'id', id, 'update', { status: 'in_progress', trip_completed_at: null }, {
      column: 'status', expected: 'completed', conflictMessage: 'transfer_status_conflict',
    })
  }
}

// Hotel-staff side of the same flag the taxi company sets via
// partner_set_transfer_payment: a plain table update rather than a new RPC,
// since the transfers_staff RLS policy already lets anyone with
// transfers.view update any column of a transfer at their own hotel --
// only the UI gates this behind canManage. Mirrors that RPC's bookkeeping
// (payment_method/paid_at/marked_paid_by) so a staff-marked payment looks
// the same to any later reader as a partner-marked one. Only 'cash' and
// 'card_pos' make sense here: 'online' is only ever set by the Stripe
// webhook path.
export async function setTransferPaymentStaff(client: SupabaseClient, id: string, paid: boolean, method?: 'cash' | 'card_pos'): Promise<void> {
  if (paid && !method) throw new Error('invalid_payment_method')
  const { data: { user } } = await client.auth.getUser()
  await mutateOneOrThrow(client, 'transfers', 'id', id, 'update', {
    payment_status: paid ? 'paid' : 'unpaid',
    payment_method: paid ? method : null,
    paid_at: paid ? new Date().toISOString() : null,
    marked_paid_by: paid ? (user?.id ?? null) : null,
  })
}

// ---------------------------------------------------------------------------
// Settings tab: the hotel's one primary taxi company + its commercial terms.
// ---------------------------------------------------------------------------

export interface TaxiCompanyOption {
  id: string
  name: string
}

export async function listTaxiCompanies(client: SupabaseClient): Promise<TaxiCompanyOption[]> {
  const { data, error } = await client
    .from('service_partners')
    .select('id, name')
    .eq('kind', 'taxi_company')
    .order('name')
  if (error) throw error
  return data as TaxiCompanyOption[]
}

export async function createTaxiCompany(client: SupabaseClient, name: string): Promise<TaxiCompanyOption> {
  const { data, error } = await client
    .from('service_partners')
    .insert({ kind: 'taxi_company', name })
    .select('id, name')
    .single()
  if (error) throw error
  return data as TaxiCompanyOption
}

// Superseded by listActiveTaxiCompaniesForHotel/assignTaxiCompany below (a
// hotel can have several active companies now, not one) -- left unused
// rather than removed, see the migration's own header for why.
export async function getPrimaryTaxiCompanyId(client: SupabaseClient, hotelId: string): Promise<string | null> {
  const { data, error } = await client.rpc('get_primary_taxi_company', { p_hotel_id: hotelId })
  if (error) throw error
  return data as string | null
}

export async function setPrimaryTaxiCompany(client: SupabaseClient, hotelId: string, taxiCompanyId: string | null): Promise<void> {
  const { error } = await client.rpc('set_primary_taxi_company', { p_hotel_id: hotelId, p_taxi_company_id: taxiCompanyId })
  if (error) throw error
}

export interface TaxiCompanyTerms {
  commission_rate: number | null
  commission_type: 'percentage' | 'fixed_amount'
  commission_basis: 'per_guest' | 'total'
  booking_notes: string | null
}

export interface ActiveTaxiCompany extends TaxiCompanyOption {
  terms: TaxiCompanyTerms
}

// Every taxi company this hotel currently has an active commercial
// relationship with -- "active" per service_partner_terms.active, not just
// "has ever had terms saved" (a hotel that stopped using one keeps its
// terms row, toggled off, instead of losing the history).
export async function listActiveTaxiCompaniesForHotel(client: SupabaseClient, hotelId: string): Promise<ActiveTaxiCompany[]> {
  const { data, error } = await client
    .from('service_partner_terms')
    .select('service_partner_id, commission_rate, commission_type, commission_basis, booking_notes, service_partners!inner(id, name, kind)')
    .eq('hotel_id', hotelId)
    .eq('active', true)
    .eq('service_partners.kind', 'taxi_company')
  if (error) throw error
  return (data as unknown as Array<{
    service_partner_id: string
    commission_rate: number | null
    commission_type: 'percentage' | 'fixed_amount'
    commission_basis: 'per_guest' | 'total'
    booking_notes: string | null
    service_partners: { id: string; name: string; kind: string }
  }>)
    .map((row) => ({
      id: row.service_partner_id,
      name: row.service_partners.name,
      terms: {
        commission_rate: row.commission_rate,
        commission_type: row.commission_type,
        commission_basis: row.commission_basis,
        booking_notes: row.booking_notes,
      },
    }))
    .sort((a, b) => a.name.localeCompare(b.name))
}

export async function getTaxiCompanyTerms(client: SupabaseClient, taxiCompanyId: string, hotelId: string): Promise<TaxiCompanyTerms | null> {
  const { data, error } = await client
    .from('service_partner_terms')
    .select('commission_rate, commission_type, commission_basis, booking_notes')
    .eq('service_partner_id', taxiCompanyId)
    .eq('hotel_id', hotelId)
    .maybeSingle()
  if (error) throw error
  return data as TaxiCompanyTerms | null
}

export async function saveTaxiCompanyTerms(client: SupabaseClient, taxiCompanyId: string, hotelId: string, terms: TaxiCompanyTerms): Promise<void> {
  const { error } = await client
    .from('service_partner_terms')
    .upsert({ service_partner_id: taxiCompanyId, hotel_id: hotelId, ...terms }, { onConflict: 'service_partner_id,hotel_id' })
  if (error) throw error
}

// Links (active: true) or unlinks (active: false) a taxi company from this
// hotel. Upserts rather than a plain update because linking a brand-new
// company has no existing service_partner_terms row to update yet -- the
// commission fields default to "none configured" (null/percentage/total),
// left for staff to fill in from the terms form same as before.
export async function setTaxiCompanyLinkActive(client: SupabaseClient, hotelId: string, taxiCompanyId: string, active: boolean): Promise<void> {
  const { error } = await client
    .from('service_partner_terms')
    .upsert(
      { service_partner_id: taxiCompanyId, hotel_id: hotelId, active },
      { onConflict: 'service_partner_id,hotel_id', ignoreDuplicates: false },
    )
  if (error) throw error
}

// Assigns, reassigns, or (with null) unassigns which of the hotel's active
// companies handles a transfer -- assign_transfer_taxi_company itself
// re-checks the company is actually active for this hotel server-side, so
// a stale client-side list can't route a transfer to a dropped company.
export async function assignTaxiCompany(client: SupabaseClient, transferId: string, taxiCompanyId: string | null): Promise<void> {
  const { error } = await client.rpc('assign_transfer_taxi_company', { p_transfer_id: transferId, p_taxi_company_id: taxiCompanyId })
  if (error) throw error
}
