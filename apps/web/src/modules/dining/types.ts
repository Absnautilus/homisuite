export interface DiningCategory {
  id: string
  hotel_id: string
  name: string
  icon: string | null
  image_url: string | null
  name_i18n: Record<string, string>
  active: boolean
  sort_order: number
}

export interface Restaurant {
  id: string
  hotel_id: string
  category_id: string
  name: string
  description: string | null
  name_i18n: Record<string, string>
  description_i18n: Record<string, string>
  is_external: boolean
  maps_url: string | null
  website_url: string | null
  phone: string | null
  address: string | null
  requires_online_booking: boolean
  active: boolean
  sort_order: number
  cuisine: string | null
  price_tier: 1 | 2 | 3 | 4 | null
  walk_minutes: number | null
  latitude: number | null
  longitude: number | null
  short_description: string | null
  guest_tags: string[]
  is_recommended: boolean
  concierge_description: string | null
  ideal_for: string | null
  guest_profile: string | null
  cover_image_url: string | null
  // Google's Place Photos terms require crediting the photo's author
  // wherever it's shown -- kept alongside the URL so every place that
  // renders cover_image_url can show it without a separate lookup.
  cover_image_attribution: string | null
  google_rating: number | null
  google_rating_count: number | null
  // The same real-world restaurant another hotel also lists, if linked --
  // see service_partners. null means "not linked yet", the default for
  // every restaurant created before this existed and for most new ones.
  partner_id: string | null
}

// A real-world external business (restaurant/experience_operator/
// taxi_company today) that more than one hotel's own catalog can link to --
// see restaurants.partner_id. Not hotel-scoped: no hotel_id, visible to any
// staff with dining.manage/experiences.manage/transfers.manage on any
// property (see 20261207180000_transfers_taxi_company_partner's own
// widening of service_partners_manage).
export interface ServicePartner {
  id: string
  kind: 'restaurant' | 'experience_operator' | 'taxi_company' | 'spa' | 'other'
  name: string
  notes: string | null
}

// One real person signed up to log into apps/partner for a given
// service_partner -- see its own migration. No email here: it lives on
// auth.users, which this table's own RLS doesn't expose to a plain select.
export interface ServicePartnerUser {
  id: string
  full_name: string
  active: boolean
  created_at: string
}

// A service_partners row as seen from one hotel's own Impostazioni tab --
// which of this hotel's restaurants link to it (a partner can also serve
// other hotels, not shown here) plus its own account list.
export interface ServicePartnerWithContext extends ServicePartner {
  restaurantNames: string[]
  users: ServicePartnerUser[]
}

export type CommercialAgreement = 'partner_commission' | 'partner_no_commission' | 'none'
export type PreferredContactMethod = 'phone' | 'whatsapp' | 'email'
// What commission_rate's number means: a percentage (0-100) of the basis
// below, or a fixed euro amount.
export type CommissionType = 'percentage' | 'fixed_amount'
// What the commission applies to: once for the whole booking, or per guest.
export type CommissionBasis = 'per_guest' | 'total'

export interface RestaurantOperationalProfile {
  restaurant_id: string
  contact_phone: string | null
  contact_email: string | null
  contact_whatsapp: string | null
  preferred_contact_method: PreferredContactMethod | null
  contact_person: string | null
  commercial_agreement: CommercialAgreement
  commission_rate: number | null
  commission_type: CommissionType
  commission_basis: CommissionBasis
  booking_notes: string | null
  difficult_times: string | null
  last_verified_on: string | null
}

export const COMMERCIAL_AGREEMENT_LABELS: Record<CommercialAgreement, string> = {
  partner_commission: 'Convenzionato con provvigione',
  partner_no_commission: 'Convenzionato senza provvigione',
  none: 'Nessun accordo',
}

export const COMMISSION_TYPE_LABELS: Record<CommissionType, string> = {
  percentage: 'Percentuale',
  fixed_amount: 'Importo fisso',
}

export const COMMISSION_BASIS_LABELS: Record<CommissionBasis, string> = {
  total: 'Sul totale della prenotazione',
  per_guest: 'Per persona',
}

export interface RestaurantHour {
  id: string
  restaurant_id: string
  day_of_week: number
  opens_at: string
  closes_at: string
}

// 'pending'/'declined' are the legacy values -- kept valid by the schema for
// rows already in that state, but new staff/guest flows use the more
// specific values below instead (see 20261006100000_dining_concierge_workflow).
export type ConfirmationStatus =
  | 'new' | 'scheduled' | 'in_progress' | 'unavailable' | 'confirmed' | 'cancelled'
  | 'pending' | 'declined'

// Whether the guest actually showed up -- separate from confirmation_status,
// which is about the booking itself (accepted/declined), not what happened
// on the day. Same three values apps/partner's own types.ts uses, so a
// partner-linked restaurant's staff-side view and partner-side view never
// disagree on what these mean.
export type AttendanceStatus = 'pending' | 'arrived' | 'no_show'

export const ATTENDANCE_STATUS_LABELS: Record<AttendanceStatus, string> = {
  pending: 'Da segnare',
  arrived: 'Arrivato',
  no_show: 'Non presentato',
}

export interface ReservationRequest {
  id: string
  hotel_id: string
  // Exactly one of the two is set -- a restaurant not on this hotel's own
  // list leaves restaurant_id null and names itself here instead.
  restaurant_id: string | null
  custom_restaurant_name: string | null
  stay_id: string | null
  room_number: string | null
  guest_name: string
  party_size: number
  reservation_date: string
  reservation_time: string
  booking_reference: string | null
  confirmation_status: ConfirmationStatus
  attendance_status: AttendanceStatus
  confirmation_note: string | null
  special_requests: string | null
  staff_notes: string | null
  source: 'staff' | 'guest'
  created_by: string | null
  assigned_to: string | null
  guest_preference_tags: string[]
  created_at: string
}

export const CONFIRMATION_STATUS_LABELS: Record<ConfirmationStatus, string> = {
  new: 'Nuova richiesta',
  scheduled: 'Da prenotare',
  in_progress: 'In attesa',
  unavailable: 'Non disponibile',
  confirmed: 'Confermata',
  cancelled: 'Annullata',
  pending: 'In attesa',
  declined: 'Rifiutata',
}

// The "Da gestire" queue only ever shows requests still open for action --
// everything else (confermata/annullata/rifiutata/da prenotare) belongs in
// "Tutte", not the urgent queue.
export const QUEUE_STATUSES: ConfirmationStatus[] = ['new', 'pending', 'in_progress', 'unavailable']

export interface ReservationAlternative {
  id: string
  reservation_id: string
  restaurant_id: string
  rank: number
}

export interface GuestTag {
  id: string
  hotel_id: string
  label: string
  active: boolean
  sort_order: number
}

export interface ReservationFeedback {
  id: string
  reservation_id: string
  rating: 1 | 2 | 3 | 4 | 5
  comment: string | null
  created_at: string
}

export const DAY_LABELS = ['Domenica', 'Lunedì', 'Martedì', 'Mercoledì', 'Giovedì', 'Venerdì', 'Sabato']

export type ChangeLogAction = 'created' | 'updated' | 'deleted'
export type ChangeLogEntityType = 'category' | 'restaurant' | 'hours' | 'reservation'

export interface ChangeLogEntry {
  id: string
  hotel_id: string
  entity_type: ChangeLogEntityType
  entity_id: string
  action: ChangeLogAction
  actor_profile_id: string | null
  actor_name: string
  summary: string
  created_at: string
}

// The one place that turns a reservation's restaurant_id/custom_restaurant_name
// pair into a display string -- every list/detail view that shows a
// reservation's restaurant calls this instead of re-deriving the same
// null-handling logic.
export function resolveRestaurantName(
  reservation: { restaurant_id: string | null; custom_restaurant_name: string | null },
  restaurants: Restaurant[],
): string {
  if (reservation.restaurant_id) {
    return restaurants.find((r) => r.id === reservation.restaurant_id)?.name ?? '—'
  }
  return reservation.custom_restaurant_name ? `Altro (${reservation.custom_restaurant_name})` : '—'
}

// Inverse of resolveRestaurantName's matching half: a typed name that
// matches one of this hotel's own restaurants (case-insensitive) resolves
// to it; anything else is kept as a one-off custom name. Shared by every
// place that writes restaurant_id/custom_restaurant_name from free text
// (creating a reservation, reassigning one) so the matching rule never
// drifts between them.
export function resolveRestaurantInput(name: string, restaurants: Restaurant[]): { restaurant_id: string | null; custom_restaurant_name: string | null } {
  const trimmed = name.trim()
  const matched = restaurants.find((r) => r.name.trim().toLowerCase() === trimmed.toLowerCase())
  return matched ? { restaurant_id: matched.id, custom_restaurant_name: null } : { restaurant_id: null, custom_restaurant_name: trimmed || null }
}
