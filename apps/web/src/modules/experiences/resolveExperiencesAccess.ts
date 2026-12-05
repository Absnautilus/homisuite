// Isolated on purpose, same shape as Dining's own resolveDiningAccess:
// zero imports, so this stays testable under plain Node. Simpler than
// Dining's three-step check, though: Experiences has no legacy
// staff_profiles bridging at all (see 20261207120000_experiences_module's
// own header comment -- its RLS is pure has_permission(), with no
// current_staff_hotel_for_module()/current_staff_manages_front_desk() gate
// to work around, since it's a brand-new module with no legacy session to
// bridge). So there's no "no-profile" dead end to distinguish here: once
// the property is entitled and bridged to a legacy hotel_id (still needed
// purely because experience_categories/experiences/
// experience_reservation_requests are hotel_id-keyed, not property_id-keyed),
// access is simply usable.
export type ExperiencesAccessState =
  | { status: 'not-entitled' }
  | { status: 'no-mapping' }
  | { status: 'compatible'; hotelId: string }

export function resolveExperiencesAccess(input: {
  entitled: boolean
  legacyHotelId: string | null
}): ExperiencesAccessState {
  if (!input.entitled) return { status: 'not-entitled' }
  if (!input.legacyHotelId) return { status: 'no-mapping' }
  return { status: 'compatible', hotelId: input.legacyHotelId }
}
