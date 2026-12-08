import type { SupabaseClient } from '@supabase/supabase-js'
import type { Transfer, TransferDriverSummary, TransferPriceTiers, TransferRequest, TransferRoute } from './types'

// Untyped SupabaseClient, same escape hatch Dining's/Experiences'/Specials'
// own api.ts use: the shared Database type (core-sdk) doesn't know about
// this module's tables, and there's no reason it should.

// Same guard as every other module's own mutateOneOrThrow: a Supabase
// .update()/.delete() with no matching row (RLS silently filtered it out,
// or the id is simply wrong) returns `error: null` and an empty result,
// not an error.
async function mutateOneOrThrow(client: SupabaseClient, table: string, idColumn: string, idValue: string, op: 'update' | 'delete', changes: Record<string, unknown> = {}): Promise<void> {
  const query = op === 'update' ? client.from(table).update(changes).eq(idColumn, idValue) : client.from(table).delete().eq(idColumn, idValue)
  const { data, error } = await query.select(idColumn)
  if (error) throw error
  if (!data || data.length === 0) {
    throw new Error(`${op} on ${table} affected no rows -- not found, or not permitted`)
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

// ---------------------------------------------------------------------------
// transfers -- confirmed bookings (post-acceptance).
// ---------------------------------------------------------------------------

export interface TransferRow extends Transfer {
  driver: TransferDriverSummary | null
  taxi_company_name: string | null
}

export async function listTransfers(client: SupabaseClient, hotelId: string): Promise<TransferRow[]> {
  const { data, error } = await client
    .from('transfers')
    .select('*, driver:transfer_drivers(id, name, phone, vehicle_info), taxi_company:service_partners(name)')
    .eq('hotel_id', hotelId)
    .order('transfer_date', { ascending: false })
    .order('transfer_time', { ascending: false })
  if (error) throw error
  return (data ?? []).map((row: Record<string, unknown>) => ({
    ...row,
    taxi_company_name: (row.taxi_company as { name: string } | null)?.name ?? null,
  })) as unknown as TransferRow[]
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

// Plain field edits (room/booking number, notes) -- the lifecycle fields
// (status, driver_id, trip timestamps) are all owned by the taxi
// company's own partner-side RPCs (partner_respond_to_transfer,
// partner_assign_driver, partner_update_trip_status) and deliberately not
// editable here; cancellation has no RPC yet either (see this step's own
// scope notes) so it isn't exposed in this UI.
export async function updateTransferFields(client: SupabaseClient, id: string, changes: Partial<Pick<Transfer, 'room_number' | 'booking_number' | 'notes'>>): Promise<void> {
  await mutateOneOrThrow(client, 'transfers', 'id', id, 'update', changes)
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
