import type { CommissionBasis, CommissionType } from '../dining/types'

export interface SpecialCategory {
  id: string
  hotel_id: string
  name: string
  icon: string | null
  image_url: string | null
  name_i18n: Record<string, string>
  active: boolean
  sort_order: number
}

export interface Special {
  id: string
  hotel_id: string
  category_id: string
  // Left for a future partner-fulfilled item (a florist, a bakery) --
  // unreferenced by any policy or RPC today. No partner-linking UI exists
  // for this module yet, unlike Experiences' own partner_id.
  partner_id: string | null
  name: string
  description: string | null
  image_url: string | null
  name_i18n: Record<string, string>
  description_i18n: Record<string, string>
  // Most items ("petali di rosa") are a single unit per order; some
  // ("pasticcini") aren't -- mirrors request_types.allows_quantity.
  allows_quantity: boolean
  // The catalog ("listino") price -- copied onto a new order's unit_price
  // by specials_default_order_unit_price if not set explicitly. null means
  // no price yet (every item created before this column existed, or one
  // whose price isn't fixed).
  price: number | null
  // Per-item override of the partner's general commission agreement
  // (service_partner_terms, set in Impostazioni → Partner). null means use
  // that general agreement -- same shape Transfer's own transfer_routes
  // commission_* columns already use.
  commission_type: CommissionType | null
  commission_basis: CommissionBasis | null
  commission_rate: number | null
  active: boolean
  sort_order: number
  created_at: string
  updated_at: string
}

// guest_requests-style vocabulary (requested/in_progress/completed/
// cancelled), not Experiences' confirm/decline shape -- there's no
// capacity invariant here, just a claim/fulfill queue.
export type SpecialOrderStatus = 'requested' | 'in_progress' | 'completed' | 'cancelled'

export const SPECIAL_ORDER_STATUS_LABELS: Record<SpecialOrderStatus, string> = {
  requested: 'Da gestire',
  in_progress: 'In lavorazione',
  completed: 'Completato',
  cancelled: 'Annullato',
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

// null in either half means "as soon as possible" -- every order placed
// before this pair of columns existed, and most phone-in orders today.
export function formatRequestedWhen(date: string | null, time: string | null): string {
  if (!date) return 'Appena possibile'
  const formatted = new Date(`${date}T00:00:00`).toLocaleDateString('it-IT', { day: '2-digit', month: 'short' })
  return time ? `${formatted} · ${time.slice(0, 5)}` : formatted
}

export interface SpecialOrder {
  id: string
  hotel_id: string
  special_id: string
  stay_id: string | null
  room_number: string | null
  booking_number: string | null
  guest_name: string
  quantity: number | null
  note: string | null
  status: SpecialOrderStatus
  assigned_department: AssignedDepartment | null
  staff_notes: string | null
  accepted_by: string | null
  accepted_at: string | null
  completed_at: string | null
  // Entered by staff as they handle the order -- null unit_price means no
  // price has been recorded yet (most orders, and every one placed before
  // this trio of columns existed). discount/surcharge default to 0 rather
  // than null so the total is always a plain sum, no branching required.
  unit_price: number | null
  discount_amount: number
  surcharge_amount: number
  // When the guest wants it, not when the order was placed (created_at) --
  // null means "as soon as possible", which is also every order placed
  // before this pair of columns existed.
  requested_date: string | null
  requested_time: string | null
  source: 'staff' | 'guest'
  created_by: string | null
  created_at: string
  updated_at: string
  payment_status: 'unpaid' | 'paid'
  payment_method: 'cash' | 'card_pos' | 'online' | null
  payment_link_url: string | null
}
