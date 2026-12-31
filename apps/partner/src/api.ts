import { supabase } from './lib/supabase'
import type {
  CommercialAgreement, CommissionBasis, CommissionType, HotelDirectoryResult, HotelRequestInitiator, HotelRequestStatus,
  NegotiationStatus, PartnerBlackoutDate, PartnerCapacity, PartnerDriver, PartnerHotelRequest, PartnerHours, PartnerKind,
  PartnerNavVisibility, PartnerPaymentMode, PartnerPaymentSettings, PartnerReservation, PartnerTerms, PartnerTransfer,
  SelfRegisterableKind,
} from './types'

// Untyped SupabaseClient (see lib/supabase.ts) -- same escape hatch the
// dining module's own apps/web/src/modules/dining/api.ts already uses for
// tables outside the shared core-sdk Database type.
interface RawReservationRow {
  id: string
  guest_name: string
  party_size: number
  reservation_date: string
  reservation_time: string
  booking_reference: string | null
  confirmation_status: PartnerReservation['confirmation_status']
  attendance_status: PartnerReservation['attendance_status']
  confirmation_note: string | null
  special_requests: string | null
  source: PartnerReservation['source']
  created_at: string
  restaurants: { name: string } | null
  hotels: { name: string } | null
}

export class NoPartnerAccountError extends Error {}
export class SignedOutError extends Error {}

// A signed-in user with no active service_partner_users row shouldn't
// normally reach the dashboard (an invited account always gets one in the
// same transaction, see invite-service-partner-user), but a deactivated
// account hits this too -- surfaced as its own error so the dashboard can
// show a clear "access revoked" message instead of an empty list.
export async function getMyPartner(): Promise<{
  servicePartnerId: string
  businessName: string
  kind: PartnerKind
  capacity: PartnerCapacity
  navVisibility: PartnerNavVisibility
  directoryAccess: boolean
  paymentSettings: PartnerPaymentSettings
}> {
  // Read locally: RLS does the actual enforcing, and once signed out there is
  // no id to query with (an empty one is a 400).
  const { data: auth, error: authError } = await supabase.auth.getSession()
  if (authError) throw authError
  if (!auth.session) throw new SignedOutError('signed_out')
  const { data, error } = await supabase
    .from('service_partner_users')
    .select(
      'service_partner_id, service_partners(name, kind, seats_indoor, seats_outdoor, availability_notes, directory_access, nav_show_transfer, nav_show_dining, nav_show_experiences, nav_show_specials)',
    )
    .eq('active', true)
    .eq('auth_user_id', auth.session.user.id)
    .maybeSingle()
  if (error) throw error
  const partner = data?.service_partners as unknown as {
    name: string
    kind: PartnerKind
    seats_indoor: number | null
    seats_outdoor: number | null
    availability_notes: string | null
    directory_access: boolean
    nav_show_transfer: boolean
    nav_show_dining: boolean
    nav_show_experiences: boolean
    nav_show_specials: boolean
  } | null
  if (!data || !partner) throw new NoPartnerAccountError('no_active_partner_account')
  const servicePartnerId = data.service_partner_id as string

  // Kept as a separate, short select -- a single service_partner_users(...)
  // select nesting this many service_partners columns at once trips
  // supabase-js's own select-string type parser (it falls back to
  // GenericStringError past a certain field count), not an RLS or runtime
  // issue.
  const paymentSettings = await getPaymentSettings(servicePartnerId)

  return {
    servicePartnerId,
    businessName: partner.name,
    kind: partner.kind,
    capacity: { seatsIndoor: partner.seats_indoor, seatsOutdoor: partner.seats_outdoor, availabilityNotes: partner.availability_notes },
    navVisibility: {
      transfer: partner.nav_show_transfer,
      dining: partner.nav_show_dining,
      experiences: partner.nav_show_experiences,
      specials: partner.nav_show_specials,
    },
    directoryAccess: partner.directory_access,
    paymentSettings,
  }
}

export async function getPaymentSettings(servicePartnerId: string): Promise<PartnerPaymentSettings> {
  const { data, error } = await supabase
    .from('service_partners')
    .select('payment_mode, stripe_connect_account_id, stripe_connect_charges_enabled, stripe_connect_payouts_enabled, stripe_connect_details_submitted, external_payment_link_url')
    .eq('id', servicePartnerId)
    .single()
  if (error) throw error
  const row = data as unknown as {
    payment_mode: PartnerPaymentMode
    stripe_connect_account_id: string | null
    stripe_connect_charges_enabled: boolean
    stripe_connect_payouts_enabled: boolean
    stripe_connect_details_submitted: boolean
    external_payment_link_url: string | null
  }
  return {
    paymentMode: row.payment_mode,
    stripeConnectAccountId: row.stripe_connect_account_id,
    stripeConnectChargesEnabled: row.stripe_connect_charges_enabled,
    stripeConnectPayoutsEnabled: row.stripe_connect_payouts_enabled,
    stripeConnectDetailsSubmitted: row.stripe_connect_details_submitted,
    externalPaymentLinkUrl: row.external_payment_link_url,
  }
}

// --- Pagamenti online (Transfer: Stripe Connect / link esterno) ----------

export async function setPaymentMode(
  servicePartnerId: string,
  paymentMode: PartnerPaymentMode,
  externalPaymentLinkUrl: string | null,
): Promise<void> {
  const { error } = await supabase.rpc('partner_set_payment_mode', {
    p_service_partner_id: servicePartnerId,
    p_payment_mode: paymentMode,
    p_external_payment_link_url: externalPaymentLinkUrl,
  })
  if (error) throw error
}

export class StripeConnectOnboardingError extends Error {
  constructor(readonly code: string | null) {
    super(code ?? 'onboarding_failed')
  }
}

export async function createStripeConnectOnboardingLink(servicePartnerId: string): Promise<string> {
  const { data, error } = await supabase.functions.invoke('create-stripe-connect-onboarding-link', {
    body: { servicePartnerId },
  })
  if (error) {
    let code: string | null = null
    const context = (error as { context?: unknown }).context
    if (context instanceof Response) {
      const payload = (await context.json().catch(() => null)) as { error?: unknown } | null
      code = typeof payload?.error === 'string' ? payload.error : null
    }
    throw new StripeConnectOnboardingError(code)
  }
  return (data as { url: string }).url
}

export async function updateCapacity(capacity: PartnerCapacity): Promise<void> {
  const { error } = await supabase.rpc('partner_update_capacity', {
    p_seats_indoor: capacity.seatsIndoor,
    p_seats_outdoor: capacity.seatsOutdoor,
    p_availability_notes: capacity.availabilityNotes,
  })
  if (error) throw error
}

export async function updateNavVisibility(visibility: PartnerNavVisibility): Promise<void> {
  const { error } = await supabase.rpc('partner_update_nav_visibility', {
    p_show_transfer: visibility.transfer,
    p_show_dining: visibility.dining,
    p_show_experiences: visibility.experiences,
    p_show_specials: visibility.specials,
  })
  if (error) throw error
}

export async function listMyHours(): Promise<PartnerHours[]> {
  const { data, error } = await supabase
    .from('service_partner_hours')
    .select('id, day_of_week, opens_at, closes_at')
    .order('day_of_week')
    .order('opens_at')
  if (error) throw error
  return (data as { id: string; day_of_week: number; opens_at: string; closes_at: string }[]).map((row) => ({
    id: row.id, dayOfWeek: row.day_of_week, opensAt: row.opens_at, closesAt: row.closes_at,
  }))
}

// Not transactional (a plain delete then insert, two round trips) -- this
// is the partner's own displayed-hours preference, not booking-critical
// data, so a failure between the two steps (leaving it briefly empty,
// recoverable by saving again) is an acceptable trade for not building a
// dedicated RPC just for this.
export async function setMyHours(servicePartnerId: string, hours: { dayOfWeek: number; opensAt: string; closesAt: string }[]): Promise<void> {
  const { error: deleteError } = await supabase.from('service_partner_hours').delete().eq('service_partner_id', servicePartnerId)
  if (deleteError) throw deleteError
  if (hours.length === 0) return
  const { error: insertError } = await supabase.from('service_partner_hours').insert(
    hours.map((h) => ({ service_partner_id: servicePartnerId, day_of_week: h.dayOfWeek, opens_at: h.opensAt, closes_at: h.closesAt })),
  )
  if (insertError) throw insertError
}

export async function listMyBlackoutDates(): Promise<PartnerBlackoutDate[]> {
  const { data, error } = await supabase
    .from('service_partner_blackout_dates')
    .select('id, blackout_date, note')
    .order('blackout_date')
  if (error) throw error
  return (data as { id: string; blackout_date: string; note: string | null }[]).map((row) => ({
    id: row.id, blackoutDate: row.blackout_date, note: row.note,
  }))
}

export async function addBlackoutDate(servicePartnerId: string, date: string, note: string | null): Promise<string> {
  const { data, error } = await supabase
    .from('service_partner_blackout_dates')
    .insert({ service_partner_id: servicePartnerId, blackout_date: date, note })
    .select('id')
    .single()
  if (error) throw error
  return (data as { id: string }).id
}

export async function deleteBlackoutDate(id: string): Promise<void> {
  const { error } = await supabase.from('service_partner_blackout_dates').delete().eq('id', id)
  if (error) throw error
}

export async function listMyReservations(): Promise<PartnerReservation[]> {
  // Both embeds need an explicit !<fkey> hint. hotels: reachable both via
  // this table's own hotel_id and via restaurant_id -> restaurants.hotel_id.
  // restaurants: reachable both via the plain restaurant_id FK and via a
  // second, composite (hotel_id, restaurant_id) FK that only exists to
  // enforce "this reservation's restaurant belongs to this reservation's
  // hotel" -- a real constraint, but PostgREST sees it as a second
  // relationship path to the same table and refuses to guess, same as the
  // hotels case. The end-to-end verification before this shipped queried a
  // simplified select with no embeds at all, so it never actually
  // exercised this exact query -- caught only once a real account hit the
  // live dashboard.
  const columns = 'id, guest_name, party_size, reservation_date, reservation_time, booking_reference, confirmation_status, attendance_status, confirmation_note, special_requests, source, created_at, restaurants!restaurant_reservation_requests_restaurant_id_fkey(name), hotels!restaurant_reservation_requests_hotel_id_fkey(name)'
  const query = (fields: string) => supabase.from('restaurant_reservation_requests')
    .select(fields)
    .order('reservation_date', { ascending: false })
    .order('reservation_time', { ascending: false })
  // Fresh databases may not yet have the attendance migration from #246.
  const result = await query(columns)
  const { data, error } = result.error?.code === '42703' && result.error.message.includes('attendance_status')
    ? await query(columns.replace('attendance_status, ', ''))
    : result
  if (error) throw error
  return (data as unknown as RawReservationRow[]).map((row) => ({
    id: row.id,
    hotel_name: row.hotels?.name ?? '—',
    restaurant_name: row.restaurants?.name ?? '—',
    guest_name: row.guest_name,
    party_size: row.party_size,
    reservation_date: row.reservation_date,
    reservation_time: row.reservation_time,
    booking_reference: row.booking_reference,
    confirmation_status: row.confirmation_status,
    attendance_status: row.attendance_status,
    confirmation_note: row.confirmation_note,
    special_requests: row.special_requests,
    source: row.source,
    created_at: row.created_at,
  }))
}

export async function respondToReservation(requestId: string, status: 'confirmed' | 'declined', note: string | null): Promise<() => Promise<void>> {
  const args = { p_module: 'dining', p_id: requestId, p_accept: status === 'confirmed', p_note: note }
  const { data, error } = await supabase.rpc('partner_decide', args)
  if (error) throw error
  return async () => {
    const { error } = await supabase.rpc('partner_decide', { ...args, p_undo: data })
    if (error) throw error
  }
}

export async function setAttendance(requestId: string, status: PartnerReservation['attendance_status']): Promise<void> {
  const { error } = await supabase.rpc('partner_set_attendance', {
    p_request_id: requestId,
    p_attendance: status,
  })
  if (error) throw error
}

// No filter string, unlike modules/housekeeping's subscribeToQueue (which
// filters by hotel_id): a partner's reservations span whichever hotel(s)
// their restaurant(s) serve, with no single tenant column to filter on
// client-side, and listMyReservations() above already reads this same
// table with no .eq() filter at all -- RLS alone (restaurant_reservation_requests'
// own partner-scoped select policy) is what actually limits visibility,
// for the realtime feed exactly as it does for the plain select.
export function subscribeToReservations(onChange: () => void) {
  const channel = supabase
    .channel(`partner-reservations-${crypto.randomUUID()}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'restaurant_reservation_requests' }, onChange)
    .subscribe()
  return () => {
    supabase.removeChannel(channel)
  }
}

interface RawTransferRow {
  id: string
  guest_first_name: string
  guest_last_name: string
  room_number: string | null
  booking_number: string | null
  pax: number
  transfer_date: string
  transfer_time: string
  direction: PartnerTransfer['direction']
  route_from: string
  route_to: string
  arrival_mode: PartnerTransfer['arrival_mode']
  estimated_arrival_time: string | null
  flight_or_train_number: string | null
  notes: string | null
  status: PartnerTransfer['status']
  taxi_response_note: string | null
  vehicle_id: string | null
  driver_id: string | null
  price: number | null
  payment_status: PartnerTransfer['payment_status']
  payment_method: PartnerTransfer['payment_method']
  paid_at: string | null
  created_at: string
  hotels: { name: string } | null
  transfer_drivers: { name: string } | null
}

// transfers.hotel_id/driver_id are both single plain FKs (unlike
// restaurant_reservation_requests' dual path to hotels), so neither embed
// needs a !fkey hint.
export async function listMyTransfers(): Promise<PartnerTransfer[]> {
  const fields = 'id, guest_first_name, guest_last_name, room_number, booking_number, pax, transfer_date, transfer_time, direction, route_from, route_to, arrival_mode, estimated_arrival_time, flight_or_train_number, notes, status, taxi_response_note, vehicle_id, driver_id, price, payment_status, payment_method, paid_at, created_at, hotels(name), transfer_drivers(name)'
  const query = (columns: string) => supabase.from('transfers').select(columns)
    .order('transfer_date', { ascending: false })
    .order('transfer_time', { ascending: false })
  const result = await query(fields)
  const { data, error } = result.error?.code === '42703' && result.error.message.includes('vehicle_id')
    ? await query(fields.replace('vehicle_id, ', ''))
    : result
  if (error) throw error
  return (data as unknown as RawTransferRow[]).map((row) => ({
    id: row.id,
    hotel_name: row.hotels?.name ?? '—',
    guest_first_name: row.guest_first_name,
    guest_last_name: row.guest_last_name,
    room_number: row.room_number,
    booking_number: row.booking_number,
    pax: row.pax,
    transfer_date: row.transfer_date,
    transfer_time: row.transfer_time,
    direction: row.direction,
    route_from: row.route_from,
    route_to: row.route_to,
    arrival_mode: row.arrival_mode,
    estimated_arrival_time: row.estimated_arrival_time,
    flight_or_train_number: row.flight_or_train_number,
    notes: row.notes,
    status: row.status,
    taxi_response_note: row.taxi_response_note,
    vehicle_id: row.vehicle_id ?? null,
    driver_id: row.driver_id,
    driver_name: row.transfer_drivers?.name ?? null,
    price: row.price,
    payment_status: row.payment_status,
    payment_method: row.payment_method,
    paid_at: row.paid_at,
    created_at: row.created_at,
  }))
}

export async function respondToTransfer(transferId: string, status: 'confirmed' | 'rejected_by_taxi', note: string | null): Promise<void> {
  const { error } = await supabase.rpc('partner_respond_to_transfer', {
    p_transfer_id: transferId,
    p_status: status,
    p_note: note,
  })
  if (error) throw error
}

export async function assignDriver(transferId: string, driverId: string): Promise<void> {
  const { error } = await supabase.rpc('partner_assign_driver', {
    p_transfer_id: transferId,
    p_driver_id: driverId,
  })
  if (error) throw error
}

export async function updateTripStatus(transferId: string, status: 'in_progress' | 'completed'): Promise<void> {
  const { error } = await supabase.rpc('partner_update_trip_status', {
    p_transfer_id: transferId,
    p_status: status,
  })
  if (error) throw error
}

// p_method is required when paid=true ('cash'/'card_pos' -- 'online' is
// reserved for a future provider webhook, never settable by hand here) and
// ignored when paid=false, which just undoes a mis-tap.
export async function setTransferPayment(transferId: string, paid: boolean, method?: 'cash' | 'card_pos'): Promise<void> {
  const { error } = await supabase.rpc('partner_set_transfer_payment', {
    p_transfer_id: transferId,
    p_paid: paid,
    p_method: paid ? method : null,
  })
  if (error) throw error
}

export class TransferPaymentLinkError extends Error {
  constructor(readonly code: string | null) {
    super(code ?? 'payment_session_failed')
  }
}

// Same create-transfer-payment-session edge function the guest's own
// tracking page calls -- verify_jwt:false, since knowing the transfer id
// is not a meaningful capability to withhold (see that function's own
// header). Lets a dispatcher or driver generate the same link by hand, to
// send it themselves, instead of waiting for the guest to open the
// tracking page and tap "Paga ora".
export async function createTransferPaymentLink(transferId: string): Promise<string> {
  const { data, error } = await supabase.functions.invoke('create-transfer-payment-session', {
    body: { transferId },
  })
  if (error) {
    let code: string | null = null
    const context = (error as { context?: unknown }).context
    if (context instanceof Response) {
      const payload = (await context.json().catch(() => null)) as { error?: unknown } | null
      code = typeof payload?.error === 'string' ? payload.error : null
    }
    throw new TransferPaymentLinkError(code)
  }
  return (data as { url: string }).url
}

// The transfer_drivers.id linked to the current driver-capability login, or
// null if this account isn't one (or isn't linked to a roster entry yet).
export async function getMyDriverId(): Promise<string | null> {
  const { data, error } = await supabase.rpc('partner_my_driver_id')
  if (error) throw error
  return (data as string | null) ?? null
}

// Whether a manager has granted this driver login the extra "vede tutte le
// corse" permission (false for every non-driver login too).
export async function getCanViewAllTransfers(servicePartnerId: string): Promise<boolean> {
  const { data, error } = await supabase.rpc('partner_driver_can_view_all', { p_partner: servicePartnerId })
  if (error) throw error
  return Boolean(data)
}

export async function listMyDrivers(): Promise<PartnerDriver[]> {
  const { data, error } = await supabase
    .from('transfer_drivers')
    .select('id, name, phone, vehicle_info, active, last_lat, last_lng, last_location_at')
    .order('active', { ascending: false })
    .order('name')
  if (error) throw error
  return (
    data as {
      id: string; name: string; phone: string; vehicle_info: string | null; active: boolean
      last_lat: number | null; last_lng: number | null; last_location_at: string | null
    }[]
  ).map((row) => ({
    id: row.id, name: row.name, phone: row.phone, vehicleInfo: row.vehicle_info, active: row.active,
    lastLat: row.last_lat, lastLng: row.last_lng, lastLocationAt: row.last_location_at,
  }))
}

// Called from the driver's own device while they have an active trip (see
// TransfersPanel's geolocation effect) -- partner_report_driver_location
// resolves which transfer_drivers row this is from auth.uid() itself, so
// no driver id is passed here.
export async function reportDriverLocation(lat: number, lng: number): Promise<void> {
  const { error } = await supabase.rpc('partner_report_driver_location', { p_lat: lat, p_lng: lng })
  if (error) throw error
}

export async function createDriver(servicePartnerId: string, name: string, phone: string, vehicleInfo: string | null): Promise<string> {
  const { data, error } = await supabase
    .from('transfer_drivers')
    .insert({ service_partner_id: servicePartnerId, name, phone, vehicle_info: vehicleInfo })
    .select('id')
    .single()
  if (error) throw error
  return (data as { id: string }).id
}

export async function setDriverActive(driverId: string, active: boolean): Promise<void> {
  const { error } = await supabase.from('transfer_drivers').update({ active }).eq('id', driverId)
  if (error) throw error
}

// Same reasoning as subscribeToReservations: no hotel_id filter, RLS
// (transfers_partner_read) is what actually scopes this to the caller's
// own taxi company.
// Mirrors apps/web's own InvitePartnerUserError/inviteServicePartnerUser
// (modules/dining/api.ts) exactly, duplicated rather than imported --
// apps/partner doesn't depend on apps/web. Same edge function, now
// authorizing either caller (see its own updated check): a manager here
// invites straight into their own service_partner_id, no hotel step.
export class InviteTeamMemberError extends Error {
  constructor(readonly code: string | null) {
    super(code ?? 'invite_failed')
  }
}

export async function inviteTeamMember(servicePartnerId: string, fullName: string, email: string): Promise<void> {
  const { error } = await supabase.functions.invoke('invite-service-partner-user', { body: { servicePartnerId, fullName, email } })
  if (error) {
    let code: string | null = null
    const context = (error as { context?: unknown }).context
    if (context instanceof Response) {
      const payload = await context.json().catch(() => null) as { error?: unknown } | null
      code = typeof payload?.error === 'string' ? payload.error : null
    }
    throw new InviteTeamMemberError(code)
  }
}

// readFunctionErrorCode: shared by every supabase.functions.invoke() error
// path in this file -- the body's own `error` code, not the library's
// generic message.
async function readFunctionErrorCode(error: unknown): Promise<string | null> {
  const context = (error as { context?: unknown } | null)?.context
  if (!(context instanceof Response)) return null
  const payload = await context.json().catch(() => null) as { error?: unknown } | null
  return typeof payload?.error === 'string' ? payload.error : null
}

// The PIN-login counterpart to inviteTeamMember, for a collaboratore with
// no email (a driver, a line worker): a manager picks a username and a
// 6-digit PIN directly, no invite email sent. Mirrors apps/web's own
// create-staff-account 'operatore' flow, scoped to service_partner_users.
export class CreateTeamMemberPinError extends Error {
  constructor(readonly code: string | null) {
    super(code ?? 'create_failed')
  }
}

export async function createTeamMemberPin(servicePartnerId: string, fullName: string, username: string, pin: string): Promise<void> {
  const { error } = await supabase.functions.invoke('create-service-partner-user-pin', { body: { servicePartnerId, fullName, username, pin } })
  if (error) throw new CreateTeamMemberPinError(await readFunctionErrorCode(error))
}

export class ResetTeamMemberPinError extends Error {
  constructor(readonly code: string | null) {
    super(code ?? 'reset_failed')
  }
}

export async function resetTeamMemberPin(memberId: string, newPin: string): Promise<void> {
  const { error } = await supabase.functions.invoke('reset-service-partner-user-pin', { body: { memberId, newPin } })
  if (error) throw new ResetTeamMemberPinError(await readFunctionErrorCode(error))
}

export function subscribeToTransfers(onChange: () => void) {
  const channel = supabase
    .channel(`partner-transfers-${crypto.randomUUID()}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'transfers' }, onChange)
    .subscribe()
  return () => {
    supabase.removeChannel(channel)
  }
}

// --- Self-registration ---------------------------------------------------

// Called once, right after signUp() gives this brand-new user a session.
// If email confirmation is on and signUp() returns no session yet, the
// caller (SignupScreen) stashes these same three values instead and
// AuthGate/Dashboard retries this exact call the first time a session
// *does* show up with no service_partner_users row yet -- see
// Dashboard.tsx's own NoPartnerAccountError branch.
export async function selfRegisterServicePartner(name: string, kind: SelfRegisterableKind, fullName: string): Promise<string> {
  const { data, error } = await supabase.rpc('self_register_service_partner', { p_name: name, p_kind: kind, p_full_name: fullName })
  if (error) throw error
  return data as string
}

// --- Hotel directory (paid: directory_access on this account's own
// service_partners row gates whether search_hotel_directory even runs) ---

export async function searchHotelDirectory(query: string): Promise<HotelDirectoryResult[]> {
  const { data, error } = await supabase.rpc('search_hotel_directory', { p_query: query.trim() || null })
  if (error) throw error
  return (data ?? []) as HotelDirectoryResult[]
}

export async function createHotelRequest(servicePartnerId: string, hotelId: string, message: string | null): Promise<void> {
  const { error } = await supabase
    .from('service_partner_hotel_requests')
    .insert({ service_partner_id: servicePartnerId, hotel_id: hotelId, initiated_by: 'partner', created_by: (await supabase.auth.getUser()).data.user?.id, message })
  if (error) throw error
}

export async function listMyHotelRequests(): Promise<PartnerHotelRequest[]> {
  const { data, error } = await supabase
    .from('service_partner_hotel_requests')
    .select('id, hotel_id, initiated_by, status, message, created_at, responded_at, hotels(name)')
    .order('created_at', { ascending: false })
  if (error) throw error
  return (data as unknown as Array<{
    id: string; hotel_id: string; initiated_by: HotelRequestInitiator; status: HotelRequestStatus
    message: string | null; created_at: string; responded_at: string | null; hotels: { name: string } | null
  }>).map((row) => ({
    id: row.id, hotelId: row.hotel_id, hotelName: row.hotels?.name ?? '—', initiatedBy: row.initiated_by,
    status: row.status, message: row.message, createdAt: row.created_at, respondedAt: row.responded_at,
  }))
}

export async function respondToHotelRequest(requestId: string, accept: boolean): Promise<void> {
  const { error } = await supabase.rpc('respond_to_partner_hotel_request', { p_request_id: requestId, p_accept: accept })
  if (error) throw error
}

// --- Terms (commission/partnership), one row per hotel this partner has
// a relationship with -- visible and proposable from both sides now. ----

export async function listMyTerms(): Promise<PartnerTerms[]> {
  const { data, error } = await supabase
    .from('service_partner_terms')
    .select('hotel_id, commercial_agreement, commission_rate, commission_type, commission_basis, booking_notes, negotiation_status, proposed_by, hotels(name)')
    .order('updated_at', { ascending: false })
  if (error) throw error
  return (data as unknown as Array<{
    hotel_id: string; commercial_agreement: CommercialAgreement; commission_rate: number | null
    commission_type: CommissionType; commission_basis: CommissionBasis; booking_notes: string | null
    negotiation_status: NegotiationStatus; proposed_by: HotelRequestInitiator | null; hotels: { name: string } | null
  }>).map((row) => ({
    hotelId: row.hotel_id, hotelName: row.hotels?.name ?? '—', commercialAgreement: row.commercial_agreement,
    commissionRate: row.commission_rate, commissionType: row.commission_type, commissionBasis: row.commission_basis,
    bookingNotes: row.booking_notes, negotiationStatus: row.negotiation_status, proposedBy: row.proposed_by,
  }))
}

export async function proposeTerms(
  servicePartnerId: string, hotelId: string,
  terms: { commercialAgreement: CommercialAgreement; commissionRate: number | null; commissionType: CommissionType; commissionBasis: CommissionBasis; bookingNotes: string | null },
): Promise<void> {
  const { error } = await supabase.rpc('propose_partner_terms', {
    p_hotel_id: hotelId, p_service_partner_id: servicePartnerId,
    p_commercial_agreement: terms.commercialAgreement, p_commission_rate: terms.commissionRate,
    p_commission_type: terms.commissionType, p_commission_basis: terms.commissionBasis, p_booking_notes: terms.bookingNotes,
  })
  if (error) throw error
}

export async function acceptTerms(servicePartnerId: string, hotelId: string): Promise<void> {
  const { error } = await supabase.rpc('accept_partner_terms', { p_hotel_id: hotelId, p_service_partner_id: servicePartnerId })
  if (error) throw error
}
