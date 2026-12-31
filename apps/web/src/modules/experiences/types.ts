import type { AcceptedQuote, ExperienceOptions } from '@homisuite/ui'
import type { CommissionBasis, CommissionType } from '../dining/types'
export interface ExperienceCategory {
  id: string
  hotel_id: string
  name: string
  icon: string | null
  image_url: string | null
  name_i18n: Record<string, string>
  active: boolean
  sort_order: number
}

export interface Experience extends ExperienceOptions {
  id: string
  hotel_id: string
  category_id: string
  // The real-world business that runs this activity, if external -- see
  // service_partners (kind = 'experience_operator'). null for a hotel-run
  // activity, set from this listing's own management panel.
  partner_id: string | null
  name: string
  description: string | null
  image_url: string | null
  name_i18n: Record<string, string>
  description_i18n: Record<string, string>
  duration_minutes: number | null
  // The participant cap a single date+time slot shares across every
  // booking for this activity -- null means "not tracked yet" (same escape
  // hatch service_partners.seats_indoor/outdoor uses): confirming a
  // booking then skips the capacity check entirely rather than treating
  // null as zero.
  max_participants: number | null
  // The catalog ("listino") price -- copied onto a new reservation's
  // unit_price by experiences_default_reservation_unit_price if not set
  // explicitly. null means no price yet.
  price: number | null
  // Per-item override of the partner's general commission agreement
  // (service_partner_terms, set in Impostazioni → Partner). null means use
  // that general agreement -- same "null falls back to the generic deal"
  // shape Transfer's own transfer_routes.commission_* columns already use.
  commission_type: CommissionType | null
  commission_basis: CommissionBasis | null
  commission_rate: number | null
  active: boolean
  sort_order: number
  created_at: string
  updated_at: string
}

// 4-state vocabulary only -- deliberately narrower than Dining's own, which
// only grew its richer new/scheduled/in_progress/unavailable states over
// many later iterations in response to real usage. Mirrors Dining's OWN
// first version instead.
export type ExperienceConfirmationStatus = 'pending' | 'confirmed' | 'declined' | 'cancelled'

export const EXPERIENCE_CONFIRMATION_STATUS_LABELS: Record<ExperienceConfirmationStatus, string> = {
  pending: 'In attesa',
  confirmed: 'Confermata',
  declined: 'Rifiutata',
  cancelled: 'Annullata',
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

export interface ExperienceReservationRequest {
  id: string
  hotel_id: string
  variant_id: string | null
  accepted_quote: AcceptedQuote | null
  experience_id: string
  stay_id: string | null
  room_number: string | null
  guest_name: string
  party_size: number
  reservation_date: string
  reservation_time: string
  booking_reference: string | null
  confirmation_status: ExperienceConfirmationStatus
  confirmation_note: string | null
  special_requests: string | null
  assigned_department: AssignedDepartment | null
  staff_notes: string | null
  source: 'staff' | 'guest'
  created_by: string | null
  created_at: string
  updated_at: string
  // Independent of confirmation_status -- a reservation sits confirmed
  // until the experience actually takes place, then gets marked done. Can
  // only be set while confirmation_status is 'confirmed' (enforced by a DB
  // check constraint, not just the UI).
  completed_at: string | null
  // Entered by staff as they handle the reservation -- same null-means-
  // not-recorded-yet shape as Specials' own SpecialOrder pricing.
  unit_price: number | null
  discount_amount: number
  surcharge_amount: number
  payment_status: 'unpaid' | 'paid'
  payment_method: 'cash' | 'card_pos' | 'online' | null
  payment_link_url: string | null
}
