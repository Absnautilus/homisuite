import type { AcceptedQuote, ExperienceOptions } from '@homisuite/ui'
export type RequestStatus = 'requested' | 'in_progress' | 'completed' | 'cancelled'
export type Department = 'reception' | 'housekeeping' | 'maintenance' | 'porter'
// An operatore's own department is only ever 'housekeeping' or 'reception'
// (the other two Department values exist for request_categories only).
// master isn't scoped to one hotel: it creates hotel admins, an admin
// creates operatori for its own hotel only.
export type StaffRole = 'master' | 'admin' | 'operatore'
export type StaffDepartment = Extract<Department, 'housekeeping' | 'reception' | 'maintenance'>

export interface RequestCategory {
  id: string
  hotel_id: string
  name: string
  name_i18n: Record<string, string>
  department: Department
  icon: string | null
  active: boolean
  sort_order: number
}

export interface RequestType {
  id: string
  category_id: string
  name: string
  name_i18n: Record<string, string>
  description: string | null
  description_i18n: Record<string, string>
  allows_quantity: boolean
  // how many the hotel actually has on hand; null = not tracked
  available_quantity: number | null
  active: boolean
  sort_order: number
}

export interface DiningCategory {
  id: string
  name: string
  icon: string | null
  image_url: string | null
  sort_order: number
}

export interface DiningRestaurant {
  id: string
  category_id: string
  name: string
  description: string | null
  is_external: boolean
  maps_url: string | null
  website_url: string | null
  phone: string | null
  address: string | null
  // The curated/guest-facing columns from the Phase 1 schema PR
  // (20261006100000_dining_concierge_workflow) -- optional because this
  // type also describes rows read from production before that migration is
  // applied there, where Postgrest simply omits columns it doesn't have.
  cuisine?: string | null
  price_tier?: 1 | 2 | 3 | 4 | null
  walk_minutes?: number | null
  short_description?: string | null
  guest_tags?: string[]
  is_recommended?: boolean
  concierge_description?: string | null
  // Set once a staff member has run "Importa da Google Maps" (or the
  // newer "Aggiorna foto") on this restaurant -- optional for the same
  // reason as the fields above.
  cover_image_url?: string | null
  cover_image_attribution?: string | null
  // Populated the same way (Google Maps import/refresh) -- optional for the
  // same before-migration reason as the fields above; null on a restaurant
  // that was never imported/refreshed from a geocodable Maps link.
  latitude?: number | null
  longitude?: number | null
}

export interface DiningHour {
  id: string
  restaurant_id: string
  day_of_week: number
  opens_at: string
  closes_at: string
}

export interface DiningPhoto {
  id: string
  image_url: string
  attribution: string | null
  sort_order: number
}

// Mirrors dining's own ConfirmationStatus (apps/web/src/modules/dining/
// types.ts) -- kept as a separate type here rather than shared across the
// two apps, same as every other dining type already duplicated between
// them (DiningCategory/DiningRestaurant/DiningHour above).
export type DiningReservationStatus =
  | 'new' | 'scheduled' | 'in_progress' | 'unavailable' | 'confirmed' | 'cancelled'
  | 'pending' | 'declined'

// One row from list_my_dining_reservations(p_token) -- the reservation's
// own columns plus the left-joined feedback, if any, flattened onto it
// (feedback_rating/feedback_comment null when none exists yet). See that
// RPC's own migration comment for why this is a flattened read rather than
// a separate feedback fetch: restaurant_reservation_feedback has no direct
// anon grant at all, by design.
export interface DiningReservation {
  id: string
  hotel_id: string
  restaurant_id: string
  reservation_date: string
  reservation_time: string
  party_size: number
  confirmation_status: DiningReservationStatus
  special_requests: string | null
  created_at: string
  feedback_rating: 1 | 2 | 3 | 4 | 5 | null
  feedback_comment: string | null
}

// Mirrors apps/web's own experience_categories/experiences read shape --
// deliberately narrower than DiningCategory/DiningRestaurant above: no
// hours/photos/price_tier/cuisine/concierge fields (experiences has none
// of those). See 20261207120000_experiences_module's own header for why
// this module mirrors Dining's first version rather than its current,
// richer shape. image_url was added to both tables later
// (20261207160000_specials_experiences_photos), same idiom as
// DiningCategory's own image_url above.
export interface ExperienceCategory {
  id: string
  hotel_id: string
  name: string
  icon: string | null
  image_url: string | null
  sort_order: number
}

export interface Experience extends ExperienceOptions {
  id: string
  hotel_id: string
  category_id: string
  partner_id: string | null
  name: string
  description: string | null
  duration_minutes: number | null
  max_participants: number | null
  image_url: string | null
}

// experience_reservation_requests' own 4-state vocabulary -- pending/
// confirmed/declined/cancelled only, unlike Dining's richer, iteratively
// grown set (DiningReservationStatus above).
export type ExperienceReservationStatus = 'pending' | 'confirmed' | 'declined' | 'cancelled'

// One row from list_my_experience_reservations(p_token). No feedback_rating/
// feedback_comment fields: experiences has no feedback table (mirrors
// Dining's own first version, before dining_reservation_feedback_rpcs).
export interface ExperienceReservation {
  id: string
  hotel_id: string
  variant_id: string | null
  accepted_quote: AcceptedQuote | null
  experience_id: string
  reservation_date: string
  reservation_time: string
  party_size: number
  confirmation_status: ExperienceReservationStatus
  special_requests: string | null
  created_at: string
  unit_price: number | null
  discount_amount: number
  surcharge_amount: number
  payment_status: 'unpaid' | 'paid'
  payment_method: 'cash' | 'card_pos' | 'online' | null
  payment_link_url: string | null
}

// Specials' catalog -- a step narrower still than Experiences (see
// 20261207130000_specials_module's own header): no duration_minutes/
// max_participants, since a special order has no scheduling or capacity
// concept at all. image_url added by the same later migration as
// Experience's own (20261207160000_specials_experiences_photos).
export interface SpecialCategory {
  id: string
  hotel_id: string
  name: string
  icon: string | null
  image_url: string | null
  sort_order: number
}

export interface Special {
  id: string
  hotel_id: string
  category_id: string
  partner_id: string | null
  name: string
  description: string | null
  allows_quantity: boolean
  image_url: string | null
}

// special_orders' own 4-state vocabulary -- the same words
// StatusBadge's own buckets already use, so no remap table is needed in
// specials-my-orders.tsx (unlike Experiences', which has to remap its own
// differently-named 4 states onto StatusBadge's buckets).
export type SpecialOrderStatus = 'requested' | 'in_progress' | 'completed' | 'cancelled'

// One row from list_my_special_orders(p_token). No reservation_date/
// reservation_time: an order has no scheduling concept (see
// 20261207131000_special_order_guest_rpcs' own header).
export interface SpecialOrder {
  id: string
  hotel_id: string
  special_id: string
  quantity: number | null
  note: string | null
  status: SpecialOrderStatus
  created_at: string
  unit_price: number | null
  discount_amount: number
  surcharge_amount: number
  payment_status: 'unpaid' | 'paid'
  payment_method: 'cash' | 'card_pos' | 'online' | null
  payment_link_url: string | null
}

// transfer_routes' own public-read shape (RLS already lets anon read
// active rows -- see transfer_routes_public_read -- no RPC needed). Each
// row is one endpoint (an airport, a station...), the hotel itself is
// always the other end; price_tiers is keyed by day/night then by a pax
// bracket ("1-4", "5", "6", "7", "8"), resolved server-side by
// compute_transfer_quote so the client never duplicates that logic.
export interface TransferRoute {
  id: string
  point_label: string
  point_category: string
  transfer_mode: string | null
  duration_minutes: number | null
  price_tiers: { day: Record<string, number>; night: Record<string, number> }
  included_bags_personal: number
  included_bags_cabin: number
  included_bags_standard: number
  included_bags_large: number
  extra_bag_price: number | null
  cancellation_policy: string | null
  vehicle_type: 'car' | 'boat' | 'car_and_boat' | null
}

export type TransferTrackingStatus =
  | 'awaiting_taxi' | 'confirmed' | 'rejected_by_taxi' | 'assigned' | 'in_progress' | 'completed' | 'cancelled'

// get_transfer_tracking's own curated shape -- no guest contact fields
// (email/phone/booking number), see the RPC's own comment for why.
export interface TransferTracking {
  status: TransferTrackingStatus
  guest_first_name: string
  guest_last_name: string
  pax: number
  transfer_date: string
  transfer_time: string
  direction: 'arrival' | 'departure'
  route_from: string
  route_to: string
  hotel_name: string
  driver_name: string | null
  driver_phone: string | null
  driver_vehicle_info: string | null
  trip_started_at: string | null
  trip_completed_at: string | null
  price: number | null
  payment_status: 'unpaid' | 'paid'
  payment_method: 'cash' | 'card_pos' | 'online' | null
  payment_link_url: string | null
  taxi_company_payment_mode: 'cash_only' | 'stripe_connect' | 'external_link' | null
}

// get_transfer_request_tracking's own status: transfer_requests' own
// 'pending'/'accepted'/'rejected' until (if) a taxi company accepts the
// request and it's promoted into a `transfers` row, at which point the
// RPC switches to that row's own richer TransferTrackingStatus instead.
export type TransferRequestTrackingStatus = TransferTrackingStatus | 'pending' | 'accepted' | 'rejected'

// get_transfer_request_tracking's own curated shape -- the prestay
// counterpart to TransferTracking above, read from transfer_requests
// (left-joined to transfers) instead of transfers alone, since a request
// a guest has just submitted has no transfers row yet. No
// trip_started_at/trip_completed_at: those only make sense once a job
// exists, and TrackingCard here falls back to driver_name's own presence
// to decide whether to show operational detail at all.
export interface TransferRequestTracking {
  status: TransferRequestTrackingStatus
  guest_first_name: string
  guest_last_name: string
  pax: number
  transfer_date: string
  transfer_time: string
  direction: 'arrival' | 'departure'
  route_from: string
  route_to: string
  hotel_name: string
  driver_name: string | null
  driver_phone: string | null
  driver_vehicle_info: string | null
}

// resolve_reservation_link's own curated shape (docs/guest-lifecycle.md
// step 4) -- the one personal link spanning pre/in/post, resolved by its
// own opaque token rather than any stay/room. `status` names the phase:
// upcoming (pre), checked_in (in), checked_out (post) -- cancelled/no_show
// render the same "not found" state as an unknown token.
export type ReservationLinkStatus = 'upcoming' | 'checked_in' | 'checked_out' | 'cancelled' | 'no_show'
export interface ReservationLinkInfo {
  reservation_id: string
  hotel_id: string
  guest_last_name: string
  confirmation_code: string
  arrival_date: string
  departure_date: string
  status: ReservationLinkStatus
  room_number: string | null
  hotel_name: string
  hotel_guest_slug: string | null
  hotel_phone: string | null
  hotel_email: string | null
  hotel_website: string | null
  brand_color: string | null
  logo_path: string | null
  logo_updated_at: string | null
  show_room_pre_arrival: boolean
  loyalty_discount_code: string | null
  review_url_google: string | null
  review_url_booking: string | null
  review_url_tripadvisor: string | null
  feedback_categories: { key: string; label: string }[] | null
  feedback_rating: number | null
  feedback_category_ratings: Record<string, number> | null
  feedback_improve_suggestion: string | null
  feedback_next_stay_wish: string | null
  feedback_general_comment: string | null
}

// get_dining_reservation_tracking/get_experience_reservation_tracking's own
// curated shape, same posture as TransferTracking above (no guest contact
// fields) -- the public pre-arrival tracking link for a request made with
// no stay/token, see create_*_request_prestay's own header.
export interface DiningReservationTracking {
  confirmation_status: DiningReservationStatus
  guest_name: string
  party_size: number
  reservation_date: string
  reservation_time: string
  restaurant_name: string | null
  hotel_name: string
}

export interface ExperienceReservationTracking {
  confirmation_status: ExperienceReservationStatus
  guest_name: string
  party_size: number
  reservation_date: string
  reservation_time: string
  experience_name: string | null
  hotel_name: string
}

export interface SpecialOrderTracking {
  status: SpecialOrderStatus
  guest_name: string
  quantity: number | null
  special_name: string | null
  hotel_name: string
  requested_date: string | null
  requested_time: string | null
}

export interface GuestRequest {
  id: string
  hotel_id: string
  stay_id: string
  room_number: string
  request_type_id: string
  quantity: number | null
  note: string | null
  status: RequestStatus
  assigned_department: Department
  accepted_by: string | null
  created_at: string
  accepted_at: string | null
  completed_at: string | null
  priority: number
  archived_at: string | null
  returned_at: string | null
}
