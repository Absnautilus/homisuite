// Isolated on purpose, same shape as Experiences'/Specials' own
// resolveXAccess: zero imports, so this stays testable under plain Node.
// Transfer has the same pure has_permission() RLS Experiences/Specials
// have (see 20261207140000_transfers_module_step1's own header) -- no
// legacy staff_profiles bridging, so no "no-profile" dead end to
// distinguish. Once the property is entitled and bridged to a legacy
// hotel_id (still needed purely because transfer_routes/transfer_requests/
// transfers are hotel_id-keyed, not property_id-keyed), access is simply
// usable.
export type TransfersAccessState =
  | { status: 'not-entitled' }
  | { status: 'no-mapping' }
  | { status: 'compatible'; hotelId: string }

export function resolveTransfersAccess(input: {
  entitled: boolean
  legacyHotelId: string | null
}): TransfersAccessState {
  if (!input.entitled) return { status: 'not-entitled' }
  if (!input.legacyHotelId) return { status: 'no-mapping' }
  return { status: 'compatible', hotelId: input.legacyHotelId }
}
