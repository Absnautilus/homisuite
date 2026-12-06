// Isolated on purpose, same shape as Experiences' own resolveExperiencesAccess:
// zero imports, so this stays testable under plain Node. Specials has the
// same pure has_permission() RLS Experiences has (see
// 20261207130000_specials_module's own header) -- no legacy staff_profiles
// bridging, so no "no-profile" dead end to distinguish. Once the property
// is entitled and bridged to a legacy hotel_id (still needed purely
// because special_categories/specials/special_orders are hotel_id-keyed,
// not property_id-keyed), access is simply usable.
export type SpecialsAccessState =
  | { status: 'not-entitled' }
  | { status: 'no-mapping' }
  | { status: 'compatible'; hotelId: string }

export function resolveSpecialsAccess(input: {
  entitled: boolean
  legacyHotelId: string | null
}): SpecialsAccessState {
  if (!input.entitled) return { status: 'not-entitled' }
  if (!input.legacyHotelId) return { status: 'no-mapping' }
  return { status: 'compatible', hotelId: input.legacyHotelId }
}
