// Pax-band keys price_tiers actually uses (see transfer_routes' own
// migration header and compute_transfer_price): "1-4" is a flat band, then
// one price per extra passenger up to "8", which also covers anything
// above it.
export type TransferPaxBand = '1-4' | '5' | '6' | '7' | '8'
export const TRANSFER_PAX_BANDS: TransferPaxBand[] = ['1-4', '5', '6', '7', '8']

export type TransferPriceTiers = {
  day: Partial<Record<TransferPaxBand, number>>
  night: Partial<Record<TransferPaxBand, number>>
}

export type TransferPointCategory = 'airport' | 'station' | 'port' | 'other'

export const TRANSFER_POINT_CATEGORY_LABELS: Record<TransferPointCategory, string> = {
  airport: 'Aeroporto',
  station: 'Stazione',
  port: 'Porto',
  other: 'Altro',
}

// Settable both by the hotel (per route, here) and by the partner (per
// fleet vehicle, partner_vehicles.vehicle_type in apps/partner) -- a route
// that needs a boat leg (e.g. a Venice water-taxi transfer) can be flagged
// as such independently of which specific vehicle a partner later assigns.
export type TransferVehicleType = 'car' | 'boat' | 'car_and_boat'

export const TRANSFER_VEHICLE_TYPE_LABELS: Record<TransferVehicleType, string> = {
  car: 'Auto',
  boat: 'Barca',
  car_and_boat: 'Auto + barca',
}

// Same three-field shape as dining/types.ts' CommissionType/CommissionBasis
// on service_partner_terms -- null means "use the hotel-wide accordo
// commerciale instead", the escape hatch this route-level override adds.
export type TransferCommissionType = 'percentage' | 'fixed_amount'
export type TransferCommissionBasis = 'per_guest' | 'total'

export interface TransferRoute {
  id: string
  hotel_id: string
  point_label: string
  point_category: TransferPointCategory
  transfer_mode: string | null
  description_arrival: Record<string, string> | null
  description_departure: Record<string, string> | null
  duration_minutes: number | null
  price_tiers: TransferPriceTiers
  // Free allowance per person, per bag type -- each of the 4 types the
  // guest form itself offers (personal/cabin/standard/large) gets its own
  // included-per-person count, not fungible across types (see
  // 20270104100000's own header for why this supersedes the single
  // included_bags column 20261208120000 originally added). The per-extra-
  // bag surcharge itself stays one flat rate regardless of which type.
  included_bags_personal: number
  included_bags_cabin: number
  included_bags_standard: number
  included_bags_large: number
  extra_bag_price: number | null
  // Free-text terms shown to guests picking this route in the catalog
  // picker (pre-arrival-screen.tsx / apps/guest). Null = no specific policy
  // set; the guest form then falls back to a generic disclaimer.
  cancellation_policy: string | null
  // Null = not specified (matches every route created before this field
  // existed). Independent of partner_vehicles.vehicle_type -- the partner's
  // own fleet vehicle assigned to a transfer isn't validated against this.
  vehicle_type: TransferVehicleType | null
  commission_type: TransferCommissionType | null
  commission_basis: TransferCommissionBasis | null
  commission_rate: number | null
  // A request on this route is auto-assigned to this company on acceptance
  // (if it's still one of the hotel's active companies) instead of staying
  // unassigned for staff to pick manually -- see TransfersTab's own picker
  // for the fallback. Null means no default, same manual-pick behavior as
  // before this field existed.
  default_taxi_company_id: string | null
  active: boolean
  sort_order: number
  created_at: string
  updated_at: string
}

export type TransferArrivalMode = 'car' | 'bus' | 'train' | 'plane' | 'ship'

export const TRANSFER_ARRIVAL_MODE_LABELS: Record<TransferArrivalMode, string> = {
  car: 'Auto propria',
  bus: 'Bus',
  train: 'Treno',
  plane: 'Aereo',
  ship: 'Nave',
}

export type TransferRequestStatus = 'pending' | 'accepted' | 'rejected'

export const TRANSFER_REQUEST_STATUS_LABELS: Record<TransferRequestStatus, string> = {
  pending: 'Da gestire',
  accepted: 'Accettata',
  rejected: 'Rifiutata',
}

// Same 4 internal teams as Housekeeping's own guest_requests.
// assigned_department (see 20261212180000's own header) -- reused by name,
// not by a shared type import, matching this codebase's module
// self-containment elsewhere.
export type AssignedDepartment = 'reception' | 'housekeeping' | 'maintenance' | 'porter'

export const ASSIGNED_DEPARTMENT_LABELS: Record<AssignedDepartment, string> = {
  reception: 'Reception',
  housekeeping: 'Housekeeping',
  maintenance: 'Maintenance',
  porter: 'Portineria',
}

export interface TransferRequest {
  id: string
  hotel_id: string
  status: TransferRequestStatus
  guest_first_name: string
  guest_last_name: string
  // Nullable: a staff-entered request (source='staff') may not have the
  // guest's contact details on hand -- a guest-submitted one always does
  // (create_transfer_request itself still requires both).
  guest_email: string | null
  guest_phone: string | null
  room_number: string | null
  booking_number: string | null
  // Manual link to Hotel Core's own stay record -- same StayLinkField
  // picker Smart Inbox already uses, never auto-matched (no PMS to match
  // against). Null for every guest-submitted (pre-arrival) request, since
  // no stay exists yet at that point.
  stay_id: string | null
  pax: number
  bags_personal: number
  bags_cabin: number
  bags_standard: number
  bags_large: number
  transfer_date: string
  transfer_time: string
  is_night_service: boolean
  direction: 'arrival' | 'departure'
  route_id: string | null
  route_from: string
  route_to: string
  quoted_price: number | null
  arrival_mode: TransferArrivalMode | null
  estimated_arrival_time: string | null
  flight_or_train_number: string | null
  flight_or_train_origin: string | null
  notes: string | null
  assigned_department: AssignedDepartment | null
  locale: string
  source: 'staff' | 'guest'
  created_by: string | null
  reviewed_at: string | null
  reviewed_by: string | null
  rejection_reason: string | null
  created_at: string
  updated_at: string
}

// Mirrors apps/guest's own TransferTrackingStatus (apps/guest/src/lib/types.ts)
// and apps/partner's PartnerTransfer status -- same vocabulary everywhere a
// transfer's lifecycle is shown.
export type TransferStatus =
  | 'awaiting_taxi' | 'confirmed' | 'rejected_by_taxi' | 'assigned'
  | 'in_progress' | 'completed' | 'cancelled'

export const TRANSFER_STATUS_LABELS: Record<TransferStatus, string> = {
  awaiting_taxi: 'In attesa di conferma taxi',
  confirmed: 'Confermato dal taxi',
  rejected_by_taxi: 'Rifiutato dal taxi',
  assigned: 'Autista assegnato',
  in_progress: 'In corso',
  completed: 'Completato',
  cancelled: 'Annullato',
}

export const TRANSFER_PAYMENT_METHOD_LABELS: Record<NonNullable<Transfer['payment_method']>, string> = {
  cash: 'Contanti',
  card_pos: 'POS',
  online: 'Online',
}

export interface Transfer {
  id: string
  hotel_id: string
  request_id: string | null
  taxi_company_id: string | null
  driver_id: string | null
  status: TransferStatus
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
  is_night_service: boolean
  direction: 'arrival' | 'departure'
  route_id: string | null
  route_from: string
  route_to: string
  arrival_mode: TransferArrivalMode | null
  estimated_arrival_time: string | null
  flight_or_train_number: string | null
  flight_or_train_origin: string | null
  notes: string | null
  locale: string
  price: number | null
  payment_status: 'unpaid' | 'paid'
  payment_method: 'cash' | 'card_pos' | 'online' | null
  payment_link_url: string | null
  taxi_response_note: string | null
  trip_started_at: string | null
  trip_completed_at: string | null
  cancelled_at: string | null
  cancelled_by: string | null
  cancellation_reason: string | null
  created_by: string | null
  created_at: string
  updated_at: string
}

// Staff-visible slice of transfer_drivers (see transfer_drivers_staff_read,
// 20261207200000) -- just enough to show who's on a transfer; everything
// else about a driver stays partner-only.
export interface TransferDriverSummary {
  id: string
  name: string
  phone: string
  vehicle_info: string | null
  // Self-reported by the driver's own browser while on an active trip
  // (see partner_report_driver_location) -- null if they have no login,
  // haven't shared a position yet, or denied the permission.
  last_lat: number | null
  last_lng: number | null
  last_location_at: string | null
}
