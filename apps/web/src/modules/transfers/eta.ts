// Rough, in-house arrival estimate until a real routing/ETA provider is
// wired in (same open decision as automatic flight-status verification --
// see the session's own backlog on that): the route's own typical duration
// (transfer_routes.duration_minutes) minus the time already elapsed since
// the driver started the trip. No coordinates exist anywhere for a pickup
// or destination point (only the driver's own live lat/lng,
// transfer_drivers.last_lat/last_lng), so a real distance-to-destination
// estimate isn't possible yet either -- this is deliberately just a
// countdown against the route's known typical duration. A provider swap
// later only replaces this one function's body; every caller already
// passes the same shape.
export function estimateEtaMinutes(input: { durationMinutes: number | null; tripStartedAt: string | null }): number | null {
  if (input.durationMinutes == null || !input.tripStartedAt) return null
  const elapsedMinutes = (Date.now() - new Date(input.tripStartedAt).getTime()) / 60000
  const remaining = Math.round(input.durationMinutes - elapsedMinutes)
  return remaining > 0 ? remaining : 0
}
