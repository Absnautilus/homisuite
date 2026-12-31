// Mirrors restaurant_reservation_requests' own confirmation_status check
// constraint (apps/web/src/modules/dining/types.ts's ConfirmationStatus) --
// 'new'/'scheduled'/'in_progress'/'unavailable' are Dining staff's own
// pre-confirmation workflow stages, added after this type was first
// written (20261006100000_dining_concierge_workflow.sql also changed the
// column's default from 'pending' to 'new'); 'pending' is now legacy-only.
// A partner's own job is still just binary (confirm/decline), so none of
// that staff-side granularity gets its own partner-facing label --
// see TERMINAL_RESERVATION_STATUSES below.
export type ReservationConfirmationStatus =
  | 'pending' | 'new' | 'scheduled' | 'in_progress' | 'unavailable' | 'confirmed' | 'declined' | 'cancelled'

// Every non-terminal status reads as "awaiting the partner's response" --
// Dining's own internal distinction between them (just submitted vs.
// staff-prescheduled vs. staff already chasing the restaurant) has no
// partner-facing meaning: the partner's own action is identical regardless
// of which one a reservation is still in.
export const TERMINAL_RESERVATION_STATUSES: ReservationConfirmationStatus[] = ['confirmed', 'declined', 'cancelled']

export type AttendanceStatus = 'pending' | 'arrived' | 'no_show'

export type PartnerKind = 'restaurant' | 'experience_operator' | 'taxi_company' | 'spa' | 'other'

// How a taxi_company incasses an ospite's online prepayment -- set by the
// company's own manager (partner_set_payment_mode), never by hotel staff.
// cash_only is the default: nothing changes for a company that never opts
// in, same as before this existed at all.
export type PartnerPaymentMode = 'cash_only' | 'stripe_connect' | 'external_link'

export interface PartnerPaymentSettings {
  paymentMode: PartnerPaymentMode
  stripeConnectAccountId: string | null
  stripeConnectChargesEnabled: boolean
  stripeConnectPayoutsEnabled: boolean
  stripeConnectDetailsSubmitted: boolean
  externalPaymentLinkUrl: string | null
}

export type TransferStatus =
  | 'awaiting_taxi' | 'confirmed' | 'rejected_by_taxi' | 'assigned' | 'in_progress' | 'completed' | 'cancelled'

export const TRANSFER_STATUS_LABELS: Record<TransferStatus, string> = {
  awaiting_taxi: 'Da confermare',
  confirmed: 'Confermato',
  rejected_by_taxi: 'Rifiutato',
  assigned: 'Autista assegnato',
  in_progress: 'In corso',
  completed: 'Completato',
  cancelled: 'Annullato',
}

// 'online' is reserved for a future prepaid/online-checkout flow -- that
// row is only ever written by that provider's own webhook, never by
// partner_set_transfer_payment, so no partner-facing UI lets anyone pick
// it by hand today (see PAYMENT_METHOD_LABELS below, which only offers
// cash/card_pos).
export type TransferPaymentStatus = 'unpaid' | 'paid'
export type TransferPaymentMethod = 'cash' | 'card_pos' | 'online'

export const PAYMENT_METHOD_LABELS: Record<TransferPaymentMethod, string> = {
  cash: 'Contanti',
  card_pos: 'POS',
  online: 'Online',
}

// Flattened shape of transfers joined with the hotel name -- same
// reasoning as PartnerReservation below: this account only ever sees rows
// for its own service_partner (transfers_partner_read), so there's no
// taxi_company_id on this type.
export interface PartnerTransfer {
  id: string
  hotel_name: string
  guest_first_name: string
  guest_last_name: string
  room_number: string | null
  booking_number: string | null
  pax: number
  transfer_date: string
  transfer_time: string
  direction: 'arrival' | 'departure'
  route_from: string
  route_to: string
  arrival_mode: 'car' | 'bus' | 'train' | 'plane' | 'ship' | null
  estimated_arrival_time: string | null
  flight_or_train_number: string | null
  notes: string | null
  status: TransferStatus
  taxi_response_note: string | null
  vehicle_id: string | null
  driver_id: string | null
  driver_name: string | null
  price: number | null
  payment_status: TransferPaymentStatus
  payment_method: TransferPaymentMethod | null
  paid_at: string | null
  created_at: string
}

export interface PartnerDriver {
  id: string
  name: string
  phone: string
  vehicleInfo: string | null
  active: boolean
  // Self-reported by the driver's own browser (see
  // partner_report_driver_location) while they have an active trip --
  // null for a driver with no login, or one who hasn't shared a position
  // yet (or ever denied the permission).
  lastLat: number | null
  lastLng: number | null
  lastLocationAt: string | null
}

export const ATTENDANCE_LABELS: Record<AttendanceStatus, string> = {
  pending: 'Da segnare',
  arrived: 'Arrivato',
  no_show: 'Non presentato',
}

// Flattened shape of restaurant_reservation_requests joined with the
// restaurant/hotel names a partner needs to tell bookings apart -- this
// account only ever sees rows for restaurants linked to its own
// service_partner (restaurant_reservation_requests_partner_read), so there's
// no partner_id/service_partner_id on this type: it would always be the
// caller's own.
export interface PartnerReservation {
  id: string
  hotel_name: string
  restaurant_name: string
  guest_name: string
  party_size: number
  reservation_date: string
  reservation_time: string
  booking_reference: string | null
  confirmation_status: ReservationConfirmationStatus
  attendance_status: AttendanceStatus
  confirmation_note: string | null
  special_requests: string | null
  source: 'staff' | 'guest'
  created_at: string
}

export interface PartnerCapacity {
  seatsIndoor: number | null
  seatsOutdoor: number | null
  availabilityNotes: string | null
}

// Whether each sidebar category shows, independent of whether the catalog
// actually has anything in it -- a manager can hide a category they still
// run (see partner_update_nav_visibility). apps/partner's own tabItems
// requires both this AND the existing catalog/kind presence check.
export interface PartnerNavVisibility {
  transfer: boolean
  dining: boolean
  experiences: boolean
  specials: boolean
}

export interface PartnerHours {
  id: string
  dayOfWeek: number
  opensAt: string
  closesAt: string
}

export interface PartnerBlackoutDate {
  id: string
  blackoutDate: string
  note: string | null
}

export const DAY_LABELS = ['Domenica', 'Lunedì', 'Martedì', 'Mercoledì', 'Giovedì', 'Venerdì', 'Sabato']

// The only three kinds a self-registering company can declare itself as
// (self_register_service_partner's own check) -- 'spa'/'other' stay
// admin-only, same as today, since nobody registers as those on their own.
export type SelfRegisterableKind = 'taxi_company' | 'restaurant' | 'experience_operator'

export interface HotelDirectoryResult {
  id: string
  name: string
}

export type HotelRequestStatus = 'pending' | 'accepted' | 'declined' | 'cancelled'
export type HotelRequestInitiator = 'hotel' | 'partner'

export interface PartnerHotelRequest {
  id: string
  hotelId: string
  hotelName: string
  initiatedBy: HotelRequestInitiator
  status: HotelRequestStatus
  message: string | null
  createdAt: string
  respondedAt: string | null
}

export type NegotiationStatus = 'proposed' | 'agreed'
export type CommercialAgreement = 'partner_commission' | 'partner_no_commission' | 'none'
export type CommissionType = 'percentage' | 'fixed_amount'
export type CommissionBasis = 'per_guest' | 'total'

export const COMMERCIAL_AGREEMENT_LABELS: Record<CommercialAgreement, string> = {
  partner_commission: 'Con commissione',
  partner_no_commission: 'Senza commissione',
  none: 'Da definire',
}
export const COMMISSION_TYPE_LABELS: Record<CommissionType, string> = {
  percentage: 'Percentuale',
  fixed_amount: 'Importo fisso',
}
export const COMMISSION_BASIS_LABELS: Record<CommissionBasis, string> = {
  per_guest: 'Per ospite',
  total: 'Sul totale',
}

export interface PartnerTerms {
  hotelId: string
  hotelName: string
  commercialAgreement: CommercialAgreement
  commissionRate: number | null
  commissionType: CommissionType
  commissionBasis: CommissionBasis
  bookingNotes: string | null
  negotiationStatus: NegotiationStatus
  proposedBy: HotelRequestInitiator | null
}
