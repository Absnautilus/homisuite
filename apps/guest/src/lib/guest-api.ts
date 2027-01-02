import { supabase } from '@/lib/supabase'
import {
  getHotelId,
  getHotelLogoPath,
  getHotelLogoUpdatedAt,
  getHotelSlugFromPath,
  getStoredHotelBranding,
  getStoredHotelId,
  getStoredHotelName,
  setResolvedHotel,
} from '@/lib/env'
import type {
  DiningCategory,
  DiningHour,
  DiningPhoto,
  DiningReservation,
  DiningReservationTracking,
  DiningRestaurant,
  Experience,
  ExperienceCategory,
  ExperienceReservation,
  ExperienceReservationTracking,
  GuestRequest,
  RequestCategory,
  RequestType,
  ReservationLinkInfo,
  Special,
  SpecialCategory,
  SpecialOrder,
  SpecialOrderTracking,
  TransferRequestTracking,
  TransferRoute,
  TransferTracking,
} from '@/lib/types'

export function isInvalidSessionError(error: unknown): boolean {
  return error instanceof Error && error.message.includes('invalid_session')
}

// Resolves this visit's hotel from the URL's slug (see
// getHotelSlugFromPath), falling back to a previously resolved id
// (localStorage) for a bare-origin revisit. Returns false when neither
// source yields a real hotel -- the caller should show an invalid-link
// screen rather than a login form that can never succeed.
export async function resolveHotelFromSlug(): Promise<boolean> {
  const slug = getHotelSlugFromPath()
  if (slug) {
    try {
      // A table-returning RPC comes back as an array of rows -- empty (not
      // an error) for an unknown or inactive slug.
      const { data, error } = await supabase.rpc('resolve_hotel_guest_slug', { p_slug: slug })
      const row = Array.isArray(data)
        ? (data[0] as
            | { id: string; name: string; brand_color: string | null; logo_path: string | null; logo_updated_at: string | null }
            | undefined)
        : undefined
      if (!error && row) {
        setResolvedHotel(row.id, row.name, {
          brandColor: row.brand_color,
          logoPath: row.logo_path,
          logoUpdatedAt: row.logo_updated_at,
        })
        return true
      }
    } catch {
      // network failure resolving the slug -- fall through to a previously
      // resolved id below rather than leaving the caller hanging
    }
  }
  const stored = getStoredHotelId()
  if (stored) {
    setResolvedHotel(stored, getStoredHotelName(), getStoredHotelBranding())
    return true
  }
  return false
}

export async function guestLogin(roomNumber: string, pin: string): Promise<string | null> {
  const { data, error } = await supabase.rpc('guest_login', {
    p_hotel_id: getHotelId(),
    p_room_number: roomNumber,
    p_pin: pin,
  })
  if (error) throw error
  return data
}

export async function fetchMenu(): Promise<{ categories: RequestCategory[]; types: RequestType[] }> {
  // request_categories/request_types RLS only checks `active`, not
  // hotel_id (a guest session has no per-hotel scope to enforce it with) —
  // this filter is what actually keeps another hotel's menu out of view.
  const categoriesRes = await supabase.from('request_categories').select('*').eq('hotel_id', getHotelId()).order('sort_order')
  if (categoriesRes.error) throw categoriesRes.error
  const categories = categoriesRes.data ?? []

  const categoryIds = categories.map((c) => c.id)
  if (categoryIds.length === 0) return { categories, types: [] }

  const typesRes = await supabase.from('request_types').select('*').in('category_id', categoryIds).order('sort_order')
  if (typesRes.error) throw typesRes.error
  return { categories, types: typesRes.data ?? [] }
}

// Dining's own public-read tables (restaurants_public_read/
// dining_categories_public_read/restaurant_hours_public_read, see
// 20260918100000_dining_module + 20261006100000_dining_concierge_workflow)
// are already gated the same way request_categories/request_types are --
// `active` plus hotel_has_module(), enforced server-side by RLS, not by
// this filter. No guest session/token needed, same as fetchMenu: this is
// public reference data (today's hours, is there a recommended spot
// nearby), not anything guest-specific.
export async function fetchDiningCatalog(): Promise<{ categories: DiningCategory[]; restaurants: DiningRestaurant[] }> {
  const hotelId = getHotelId()
  const categoriesRes = await supabase.from('dining_categories').select('*').eq('hotel_id', hotelId).order('sort_order')
  if (categoriesRes.error) throw categoriesRes.error
  const categories = (categoriesRes.data ?? []) as DiningCategory[]

  const restaurantsRes = await supabase.from('restaurants').select('*').eq('hotel_id', hotelId).order('sort_order')
  if (restaurantsRes.error) throw restaurantsRes.error
  const restaurants = (restaurantsRes.data ?? []) as DiningRestaurant[]

  return { categories, restaurants }
}

export async function fetchDiningHours(restaurantId: string): Promise<DiningHour[]> {
  const { data, error } = await supabase.from('restaurant_hours').select('*').eq('restaurant_id', restaurantId).order('day_of_week').order('opens_at')
  if (error) throw error
  return (data ?? []) as DiningHour[]
}

// One query for every restaurant's hours instead of fetchDiningHours in a
// loop -- lets Discover/CategoryList show an "open now" badge on every row
// up front, not just on the one restaurant a guest has tapped into.
export async function fetchDiningHoursForRestaurants(restaurantIds: string[]): Promise<DiningHour[]> {
  if (restaurantIds.length === 0) return []
  const { data, error } = await supabase.from('restaurant_hours').select('*').in('restaurant_id', restaurantIds)
  if (error) throw error
  return (data ?? []) as DiningHour[]
}

// Same public-read trust model as fetchDiningHours above -- restaurant_photos'
// own RLS (restaurant_photos_public_read) already gates this to active,
// guest-facing restaurants.
export async function fetchDiningPhotos(restaurantId: string): Promise<DiningPhoto[]> {
  const { data, error } = await supabase.from('restaurant_photos').select('id, image_url, attribution, sort_order').eq('restaurant_id', restaurantId).order('sort_order')
  if (error) throw error
  return (data ?? []) as DiningPhoto[]
}

// create_dining_reservation_request (20261006110000_dining_guest_reservation_rpc)
// mirrors createGuestRequest's own shape exactly: same token, same
// 'invalid_session' contract, same SECURITY DEFINER RPC as the only way an
// anon guest ever touches restaurant_reservation_requests.
// Returns the created row's id (the RPC itself returns the full row) so a
// caller can offer Ctrl+Z straight after submitting: undo = cancel this
// exact reservation via cancelDiningReservation, no separate "delete" RPC
// needed since a brand-new reservation is always in a cancellable state.
export async function createDiningReservationRequest(
  token: string,
  restaurantId: string,
  reservationDate: string,
  reservationTime: string,
  partySize: number,
  specialRequests: string | null,
): Promise<string> {
  const { data, error } = await supabase.rpc('create_dining_reservation_request', {
    p_token: token,
    p_restaurant_id: restaurantId,
    p_reservation_date: reservationDate,
    p_reservation_time: reservationTime,
    p_party_size: partySize,
    p_special_requests: specialRequests,
  })
  if (error) throw error
  return (data as DiningReservation).id
}

// cancel_dining_reservation mirrors cancel_my_request's own shape (same
// token, same single UPDATE...WHERE...RETURNING, same
// '<thing>_not_cancellable' error when the WHERE clause matches nothing --
// already cancelled/declined, or the date has passed). Allowed from any of
// those states including 'confirmed', unlike cancel_my_request's narrower
// "only while requested" rule: a dining reservation already has its own
// staff/partner-run lifecycle past the initial request that a Housekeeping
// request doesn't, so plans changing after a partner already said yes is a
// real case here.
export async function cancelDiningReservation(token: string, reservationId: string): Promise<DiningReservation> {
  const { data, error } = await supabase.rpc('cancel_dining_reservation', {
    p_token: token,
    p_reservation_id: reservationId,
  })
  if (error) throw error
  return data
}

// list_my_dining_reservations (20261105200000_dining_reservation_feedback_rpcs)
// mirrors listMyRequests' own shape exactly -- same token-based identity,
// same table-returning RPC pattern. Each row already carries its own
// feedback_rating/feedback_comment (null when none exists), so the guest
// app never needs a separate feedback fetch.
export async function listMyDiningReservations(token: string): Promise<DiningReservation[]> {
  const { data, error } = await supabase.rpc('list_my_dining_reservations', { p_token: token })
  if (error) throw error
  return data ?? []
}

// create_dining_reservation_feedback (20261105200000_dining_reservation_feedback_rpcs):
// the post-dinner star rating. An upsert server-side -- calling this again
// for the same reservation revises the rating/comment already on file
// rather than erroring, so the caller doesn't need to know in advance
// whether this is a first submission or an edit.
export async function createDiningReservationFeedback(
  token: string,
  reservationId: string,
  rating: 1 | 2 | 3 | 4 | 5,
  comment: string | null,
): Promise<void> {
  const { error } = await supabase.rpc('create_dining_reservation_feedback', {
    p_token: token,
    p_reservation_id: reservationId,
    p_rating: rating,
    p_comment: comment,
  })
  if (error) throw error
}

// experience_categories_public_read/experiences_public_read's own trust
// model, same as fetchDiningCatalog above: anon-readable, gated server-side
// by hotel_has_module()/active, not by this filter.
export async function fetchExperiencesCatalog(): Promise<{ categories: ExperienceCategory[]; experiences: Experience[] }> {
  const hotelId = getHotelId()
  const categoriesRes = await supabase.from('experience_categories').select('*').eq('hotel_id', hotelId).order('sort_order')
  if (categoriesRes.error) throw categoriesRes.error
  const categories = (categoriesRes.data ?? []) as ExperienceCategory[]

  const experiencesRes = await supabase.from('experiences').select('*').eq('hotel_id', hotelId).order('sort_order')
  if (experiencesRes.error) throw experiencesRes.error
  const experiences = (experiencesRes.data ?? []) as Experience[]

  return { categories, experiences }
}

// create_experience_reservation_request (20261207122000_experience_guest_reservation_rpcs)
// mirrors createDiningReservationRequest's own shape exactly -- same token,
// same 'invalid_session' contract, same SECURITY DEFINER RPC as the only
// way an anon guest ever touches experience_reservation_requests. Returns
// the created row's id so a caller can offer Ctrl+Z straight after
// submitting, same as Dining's own reasoning above.
export async function createExperienceReservationRequest(
  token: string,
  experienceId: string,
  reservationDate: string,
  reservationTime: string,
  partySize: number,
  specialRequests: string | null,
  quote: import('@homisuite/ui').AcceptedQuote,
): Promise<string> {
  const { data, error } = await supabase.rpc('book_experience', {
    p_variant_id: quote.variant?.id ?? null,
    p_expected: quote,
    p_token: token,
    p_experience_id: experienceId,
    p_reservation_date: reservationDate,
    p_reservation_time: reservationTime,
    p_party_size: partySize,
    p_special_requests: specialRequests,
  })
  if (error) throw error
  return (data as ExperienceReservation).id
}

// cancel_experience_reservation mirrors cancel_dining_reservation's own
// shape exactly (same token, same single UPDATE...WHERE...RETURNING, same
// 'reservation_not_cancellable' error when the WHERE clause matches
// nothing -- already cancelled/declined, or the date has passed).
export async function cancelExperienceReservation(token: string, reservationId: string): Promise<ExperienceReservation> {
  const { data, error } = await supabase.rpc('cancel_experience_reservation', {
    p_token: token,
    p_reservation_id: reservationId,
  })
  if (error) throw error
  return data
}

// list_my_experience_reservations mirrors listMyDiningReservations' own
// shape exactly -- same token-based identity, same table-returning RPC
// pattern. No feedback join: experiences has no feedback table (mirrors
// Dining's own first version, before dining_reservation_feedback_rpcs).
export async function listMyExperienceReservations(token: string): Promise<ExperienceReservation[]> {
  const { data, error } = await supabase.rpc('list_my_experience_reservations', { p_token: token })
  if (error) throw error
  return data ?? []
}

// Specials' catalog -- same anon-readable model as fetchExperiencesCatalog,
// gated server-side by hotel_has_module()/active, not by this filter.
export async function fetchSpecialsCatalog(): Promise<{ categories: SpecialCategory[]; specials: Special[] }> {
  const hotelId = getHotelId()
  const categoriesRes = await supabase.from('special_categories').select('*').eq('hotel_id', hotelId).order('sort_order')
  if (categoriesRes.error) throw categoriesRes.error
  const categories = (categoriesRes.data ?? []) as SpecialCategory[]

  const specialsRes = await supabase.from('specials').select('*').eq('hotel_id', hotelId).order('sort_order')
  if (specialsRes.error) throw specialsRes.error
  const specials = (specialsRes.data ?? []) as Special[]

  return { categories, specials }
}

// create_special_order_request (20261207131000_special_order_guest_rpcs)
// mirrors createExperienceReservationRequest's own shape, minus the date/
// time this RPC doesn't take -- a special order has no scheduling concept.
export async function createSpecialOrderRequest(
  token: string,
  specialId: string,
  quantity: number | null,
  note: string | null,
): Promise<string> {
  const { data, error } = await supabase.rpc('create_special_order_request', {
    p_token: token,
    p_special_id: specialId,
    p_quantity: quantity,
    p_note: note,
  })
  if (error) throw error
  return (data as SpecialOrder).id
}

// cancel_special_order mirrors cancelExperienceReservation's own shape --
// same token, same single UPDATE...WHERE...RETURNING, same
// 'order_not_cancellable' error when the WHERE clause matches nothing.
// Unlike Experiences' own cancel, there's no reservation_date bound to
// check (an order has no date), so it's cancellable from any non-terminal
// state regardless of when it was placed.
export async function cancelSpecialOrder(token: string, orderId: string): Promise<SpecialOrder> {
  const { data, error } = await supabase.rpc('cancel_special_order', {
    p_token: token,
    p_order_id: orderId,
  })
  if (error) throw error
  return data
}

// list_my_special_orders mirrors listMyExperienceReservations' own shape
// exactly -- same token-based identity, same table-returning RPC pattern.
export async function listMySpecialOrders(token: string): Promise<SpecialOrder[]> {
  const { data, error } = await supabase.rpc('list_my_special_orders', { p_token: token })
  if (error) throw error
  return data ?? []
}

export async function createGuestRequest(
  token: string,
  requestTypeId: string,
  quantity: number | null,
  note: string | null,
): Promise<GuestRequest> {
  const { data, error } = await supabase.rpc('create_guest_request', {
    p_token: token,
    p_request_type_id: requestTypeId,
    p_quantity: quantity,
    p_note: note,
  })
  if (error) throw error
  return data
}

export async function listMyRequests(token: string): Promise<GuestRequest[]> {
  const { data, error } = await supabase.rpc('list_my_requests', { p_token: token })
  if (error) throw error
  return data ?? []
}

export interface AvailableModule {
  slug: string
  display_name: string
}

// First step toward this hotel's guest experience becoming a real
// directory of services instead of a single hardcoded Housekeeping flow:
// which guest-facing modules (see modules.guest_facing) the hotel's mapped
// Core property actually has enabled. Keyed by hotel_id, not a guest
// session token -- same trust model as fetchMenu's request_categories
// lookup below: which service categories a hotel offers isn't sensitive,
// and no per-guest data is involved. Today this only ever returns
// guest_requests; the caller (guest-app.tsx) skips the directory screen
// entirely whenever there's exactly one.
export async function fetchAvailableModules(): Promise<AvailableModule[]> {
  const { data, error } = await supabase.rpc('guest_available_modules', { p_hotel_id: getHotelId() })
  if (error) throw error
  return data ?? []
}

export interface StayInfo {
  // The token's own hotel -- compare against getHotelId() (the one
  // currently resolved from the URL slug) before trusting this stay at
  // all; see guest-app.tsx's own cross-hotel session guard.
  hotel_id: string
  room_number: string
  guest_last_name: string
  check_out_at: string
  hotel_name: string | null
  hotel_phone: string | null
  hotel_address: string | null
  hotel_email: string | null
  // "HH:MM" (Settings' "Orario check-out predefinito"), or null if the
  // hotel never set one -- see Greeting.tsx for the fallback to
  // check_out_at's own time-of-day.
  hotel_check_out_time: string | null
  hotel_wifi_network: string | null
  hotel_wifi_password: string | null
  hotel_breakfast_hours: string | null
  hotel_bar_hours: string | null
  // Storage path in the "property-logos" bucket, e.g. "<property_id>/logo.png"
  // -- always resolved when the hotel has a Core mapping, whether or not a
  // logo was actually uploaded there. hotel_logo_updated_at is the real
  // "has a logo" signal (see getHotelLogoUrl below); hotel_logo_path alone
  // is never enough to know a logo exists.
  hotel_logo_path: string | null
  hotel_logo_updated_at: string | null
  // Hex string ("#0f9d78", Settings' "Colore del marchio"), or null if the
  // hotel never customized it -- see index.css's default --accent for the
  // fallback.
  hotel_brand_color: string | null
  hotel_website: string | null
  // Today's housekeeping_room_tasks.do_not_disturb for this room (false if
  // no task row exists yet) -- see setRoomDoNotDisturb below, the one
  // thing a guest can flip themselves on that row.
  do_not_disturb: boolean
  // IANA zone (properties.timezone, "UTC" if the property has no Core
  // mapping) -- Dining's "open now" badge/map compare against this, not the
  // guest's own device time zone, same reasoning apps/web's RestaurantsTab
  // already uses.
  hotel_timezone: string
}

export async function getStayInfo(token: string): Promise<StayInfo | null> {
  const p_task_date = new Date().toISOString().slice(0, 10)
  const { data, error } = await supabase.rpc('guest_stay_info', { p_token: token, p_task_date })
  if (error) throw error
  return data?.[0] ?? null
}

// Flips "Non disturbare" for the guest's own room, today -- writes
// straight into the same housekeeping_room_tasks row Pulizia camera
// (apps/web) reads, via guest_set_do_not_disturb (upserts a placeholder
// task if the manager hasn't generated today's board yet). Nothing else
// on that row is guest-editable; see the RPC's own guard-trigger carve-out.
export async function setRoomDoNotDisturb(token: string, enabled: boolean): Promise<boolean> {
  const p_task_date = new Date().toISOString().slice(0, 10)
  const { data, error } = await supabase.rpc('guest_set_do_not_disturb', { p_token: token, p_task_date, p_enabled: enabled })
  if (error) throw error
  return data as boolean
}

// Same "<bucket>/<path>?v=<logoUpdatedAt>" URL apps/web's own Settings page
// builds for the staff-facing logo preview -- null whenever the hotel never
// uploaded one, so the navbar can fall back to the generic Homisuite mark
// instead of requesting a file that was never there.
export function getHotelLogoUrl(stay: Pick<StayInfo, 'hotel_logo_path' | 'hotel_logo_updated_at'>): string | null {
  if (!stay.hotel_logo_path || !stay.hotel_logo_updated_at) return null
  const { data } = supabase.storage.from('property-logos').getPublicUrl(stay.hotel_logo_path)
  return `${data.publicUrl}?v=${encodeURIComponent(stay.hotel_logo_updated_at)}`
}

// Same URL, built from the slug-resolution cache (env.ts) instead of a
// StayInfo row -- for the LoginScreen, which renders before a guest session
// (and therefore a StayInfo) exists.
export function getPreLoginHotelLogoUrl(): string | null {
  return getHotelLogoUrl({ hotel_logo_path: getHotelLogoPath(), hotel_logo_updated_at: getHotelLogoUpdatedAt() })
}

export async function cancelMyRequest(token: string, requestId: string): Promise<GuestRequest> {
  const { data, error } = await supabase.rpc('cancel_my_request', {
    p_token: token,
    p_request_id: requestId,
  })
  if (error) throw error
  return data
}

// No hotel/stay context at all -- unlike every other call in this file,
// the public transfer tracking page (see App.tsx's own path check) reaches
// this with nothing but the transfer's own id in the URL. Returns null for
// an unknown id (the RPC returns zero rows rather than erroring).
export async function getTransferTracking(transferId: string): Promise<TransferTracking | null> {
  const { data, error } = await supabase.rpc('get_transfer_tracking', { p_transfer_id: transferId })
  if (error) throw error
  return Array.isArray(data) ? ((data[0] as TransferTracking | undefined) ?? null) : null
}

export class TransferPaymentError extends Error {
  constructor(readonly code: string | null) {
    super(code ?? 'payment_session_failed')
  }
}

export class ItemPaymentError extends Error {
  constructor(readonly code: string | null) {
    super(code ?? 'payment_session_failed')
  }
}

// Experiences/Specials counterpart to createTransferPaymentSession, called
// from the guest's own authenticated "le mie prenotazioni"/"i miei ordini"
// views rather than a public tracking link -- same create-item-payment-session
// edge function, module-dispatched, returns the URL to redirect to either way.
export async function createItemPaymentSession(itemModule: 'experiences' | 'specials', id: string): Promise<string> {
  const { data, error } = await supabase.functions.invoke('create-item-payment-session', {
    body: { module: itemModule, id },
  })
  if (error) {
    let code: string | null = null
    const context = (error as { context?: unknown }).context
    if (context instanceof Response) {
      const payload = (await context.json().catch(() => null)) as { error?: unknown } | null
      code = typeof payload?.error === 'string' ? payload.error : null
    }
    throw new ItemPaymentError(code)
  }
  return (data as { url: string }).url
}

// Called from the "Paga ora" button on the public tracking page. Returns
// the URL to redirect the guest to -- a Stripe Checkout Session
// (stripe_connect) or the taxi company's own link (external_link); the
// edge function itself decides which, the guest app never needs to know.
export async function createTransferPaymentSession(transferId: string): Promise<string> {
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
    throw new TransferPaymentError(code)
  }
  return (data as { url: string }).url
}

// ---------------------------------------------------------------------------
// Pre-arrival (no stay/token): a guest who hasn't checked in yet has no
// token to pass create_*_reservation_request -- these four mirror
// create_transfer_request's own shape instead (hotel slug, no stay at all,
// the guest's own name/email/phone carried on the row since there's no
// room/Smart Inbox for staff to reach them through otherwise). Each
// returns the created row's id, used to build its own tracking link under
// /pre-arrivo/<modulo>/<id> (see App.tsx) -- transfer included, even
// though create_transfer_request's row isn't trackable via
// get_transfer_tracking yet (that one reads `transfers`, the operational
// job created only once a taxi company accepts the request; see
// get_transfer_request_tracking below for the request-stage tracking a
// just-submitted prestay transfer actually needs).
// ---------------------------------------------------------------------------

export interface PrestayTransferInput {
  guestFirstName: string
  guestLastName: string
  guestEmail: string
  guestPhone: string
  roomNumber: string | null
  bookingNumber: string | null
  pax: number
  bagsPersonal: number
  bagsCabin: number
  bagsStandard: number
  bagsLarge: number
  transferDate: string
  transferTime: string
  direction: 'arrival' | 'departure'
  routeId: string | null
  routeFrom: string
  routeTo: string
  arrivalMode: 'car' | 'bus' | 'train' | 'plane' | 'ship' | null
  flightOrTrainNumber: string | null
  notes: string | null
  locale: string
}

export async function createTransferRequestPrestay(input: PrestayTransferInput): Promise<string> {
  const { data, error } = await supabase.rpc('create_transfer_request', {
    p_hotel_slug: getHotelSlugFromPath(),
    p_guest_first_name: input.guestFirstName,
    p_guest_last_name: input.guestLastName,
    p_guest_email: input.guestEmail,
    p_guest_phone: input.guestPhone,
    p_pax: input.pax,
    p_bags_personal: input.bagsPersonal,
    p_bags_cabin: input.bagsCabin,
    p_bags_standard: input.bagsStandard,
    p_bags_large: input.bagsLarge,
    p_transfer_date: input.transferDate,
    p_transfer_time: input.transferTime,
    p_direction: input.direction,
    p_route_id: input.routeId,
    p_route_from: input.routeFrom,
    p_route_to: input.routeTo,
    p_room_number: input.roomNumber,
    p_booking_number: input.bookingNumber,
    p_arrival_mode: input.arrivalMode,
    p_flight_or_train_number: input.flightOrTrainNumber,
    p_notes: input.notes,
    p_locale: input.locale,
  })
  if (error) throw error
  return (data as { id: string }).id
}

// transfer_routes_public_read already lets anon read a hotel's active
// routes directly (same RLS-backed pattern as fetchDiningCatalog etc.
// below) -- no RPC needed. This is the "catalog" the guest form's own
// route picker and price preview are built from.
export async function fetchTransferRoutes(): Promise<TransferRoute[]> {
  const { data, error } = await supabase
    .from('transfer_routes')
    .select('id, point_label, point_category, transfer_mode, duration_minutes, price_tiers, included_bags_personal, included_bags_cabin, included_bags_standard, included_bags_large, extra_bag_price, cancellation_policy, vehicle_type')
    .eq('hotel_id', getHotelId())
    .eq('active', true)
    .order('sort_order')
  if (error) throw error
  return (data ?? []) as TransferRoute[]
}

// Same tier/night-time resolution create_transfer_request itself calls
// server-side (compute_transfer_quote, granted to PUBLIC) -- the client
// never reimplements that logic, just previews it live as the guest picks
// a route/pax/bag count/time, before they submit.
export async function computeTransferQuote(
  routeId: string, pax: number,
  bagsPersonal: number, bagsCabin: number, bagsStandard: number, bagsLarge: number,
  transferTime: string,
): Promise<number | null> {
  const { data, error } = await supabase.rpc('compute_transfer_quote', {
    p_route_id: routeId,
    p_pax: pax,
    p_bags_personal: bagsPersonal,
    p_bags_cabin: bagsCabin,
    p_bags_standard: bagsStandard,
    p_bags_large: bagsLarge,
    p_transfer_time: transferTime,
  })
  if (error) throw error
  return data as number | null
}

export interface PrestayContact {
  guestName: string
  guestEmail: string
  guestPhone: string
  roomNumber: string | null
  bookingReference: string | null
}

export async function createDiningReservationRequestPrestay(
  contact: PrestayContact,
  restaurantId: string,
  reservationDate: string,
  reservationTime: string,
  partySize: number,
  specialRequests: string | null,
): Promise<string> {
  const { data, error } = await supabase.rpc('create_dining_reservation_request_prestay', {
    p_hotel_slug: getHotelSlugFromPath(),
    p_restaurant_id: restaurantId,
    p_guest_name: contact.guestName,
    p_guest_email: contact.guestEmail,
    p_guest_phone: contact.guestPhone,
    p_reservation_date: reservationDate,
    p_reservation_time: reservationTime,
    p_party_size: partySize,
    p_special_requests: specialRequests,
    p_room_number: contact.roomNumber,
    p_booking_reference: contact.bookingReference,
  })
  if (error) throw error
  return (data as DiningReservation).id
}

export async function getDiningReservationTracking(reservationId: string): Promise<DiningReservationTracking | null> {
  const { data, error } = await supabase.rpc('get_dining_reservation_tracking', { p_reservation_id: reservationId })
  if (error) throw error
  return Array.isArray(data) ? ((data[0] as DiningReservationTracking | undefined) ?? null) : null
}

export async function createExperienceReservationRequestPrestay(
  contact: PrestayContact,
  experienceId: string,
  reservationDate: string,
  reservationTime: string,
  partySize: number,
  specialRequests: string | null,
): Promise<string> {
  const { data, error } = await supabase.rpc('create_experience_reservation_request_prestay', {
    p_hotel_slug: getHotelSlugFromPath(),
    p_experience_id: experienceId,
    p_guest_name: contact.guestName,
    p_guest_email: contact.guestEmail,
    p_guest_phone: contact.guestPhone,
    p_reservation_date: reservationDate,
    p_reservation_time: reservationTime,
    p_party_size: partySize,
    p_special_requests: specialRequests,
    p_room_number: contact.roomNumber,
    p_booking_reference: contact.bookingReference,
  })
  if (error) throw error
  return (data as ExperienceReservation).id
}

export async function getExperienceReservationTracking(reservationId: string): Promise<ExperienceReservationTracking | null> {
  const { data, error } = await supabase.rpc('get_experience_reservation_tracking', { p_reservation_id: reservationId })
  if (error) throw error
  return Array.isArray(data) ? ((data[0] as ExperienceReservationTracking | undefined) ?? null) : null
}

export async function createSpecialOrderRequestPrestay(
  contact: PrestayContact,
  specialId: string,
  quantity: number | null,
  note: string | null,
  requestedDate: string | null,
  requestedTime: string | null,
): Promise<string> {
  const { data, error } = await supabase.rpc('create_special_order_request_prestay', {
    p_hotel_slug: getHotelSlugFromPath(),
    p_special_id: specialId,
    p_guest_name: contact.guestName,
    p_guest_email: contact.guestEmail,
    p_guest_phone: contact.guestPhone,
    p_quantity: quantity,
    p_note: note,
    p_room_number: contact.roomNumber,
    p_booking_reference: contact.bookingReference,
    p_requested_date: requestedDate,
    p_requested_time: requestedTime,
  })
  if (error) throw error
  return (data as SpecialOrder).id
}

export async function getSpecialOrderTracking(orderId: string): Promise<SpecialOrderTracking | null> {
  const { data, error } = await supabase.rpc('get_special_order_tracking', { p_order_id: orderId })
  if (error) throw error
  return Array.isArray(data) ? ((data[0] as SpecialOrderTracking | undefined) ?? null) : null
}

// Reads transfer_requests (left-joined to transfers), not transfers alone
// -- see this file's own prestay section header for why getTransferTracking
// isn't reused here. transferId is a transfer_requests.id, the same id
// createTransferRequestPrestay returns.
export async function getTransferRequestTracking(transferId: string): Promise<TransferRequestTracking | null> {
  const { data, error } = await supabase.rpc('get_transfer_request_tracking', { p_request_id: transferId })
  if (error) throw error
  return Array.isArray(data) ? ((data[0] as TransferRequestTracking | undefined) ?? null) : null
}

// docs/guest-lifecycle.md step 4: the one personal link spanning
// pre/in/post. Resolving it needs no hotel-slug/session context at all --
// resolve_reservation_link returns the hotel's own branding alongside the
// reservation, the same self-contained shape get_transfer_tracking uses.
export async function resolveReservationLink(token: string): Promise<ReservationLinkInfo | null> {
  const { data, error } = await supabase.rpc('resolve_reservation_link', { p_token: token })
  if (error) throw error
  return Array.isArray(data) ? ((data[0] as ReservationLinkInfo | undefined) ?? null) : null
}

// Once the reservation is checked_in, bridges the link into the ordinary,
// unmodified in-stay session mechanism (same token shape guestLogin's own
// guest_login returns) -- null if the reservation isn't checked in, or its
// stay has already been closed.
export async function mintStaySessionFromReservationLink(token: string): Promise<string | null> {
  const { data, error } = await supabase.rpc('mint_stay_session_from_reservation_link', { p_token: token })
  if (error) throw error
  return data
}

// docs/guest-lifecycle.md step 5: only accepted once checked_out (enforced
// server-side, not just by the UI only showing this post-stay) -- a rating
// resubmission just replaces the previous one, same idiom as the link
// token itself.
export async function submitReservationFeedback(
  token: string,
  rating: number,
  categoryRatings: Record<string, number>,
  improveSuggestion: string | null,
  nextStayWish: string | null,
  generalComment: string | null,
): Promise<boolean> {
  const { data, error } = await supabase.rpc('submit_reservation_feedback', {
    p_token: token,
    p_rating: rating,
    p_category_ratings: categoryRatings,
    p_improve_suggestion: improveSuggestion,
    p_next_stay_wish: nextStayWish,
    p_general_comment: generalComment,
  })
  if (error) throw error
  return Boolean(data)
}
