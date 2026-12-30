import type { SupabaseClient } from '@supabase/supabase-js'

// Reception-specific data the shared useTodayOperations() hook doesn't
// cover: arrivals/departures/in-house (via a dedicated RPC, see its own
// migration comment for why) and today's room-readiness snapshot (a direct
// query against Housekeeping's own property_id-native board -- read-only,
// no new table, same RLS every Housekeeping view already relies on).

export interface FrontDeskSummary {
  arrivalsToday: number
  departuresToday: number
  inHouse: number
}

export async function loadFrontDeskSummary(client: SupabaseClient, propertyId: string): Promise<FrontDeskSummary | null> {
  // Narrow-cast like every other hand-added RPC in this codebase until
  // database.ts is regenerated (see getDiningLegacyHotelId's own comment).
  const { data, error } = await client.rpc(
    'reception_today_summary' as never,
    { p_property_id: propertyId } as never,
  ) as { data: { arrivals_today: number; departures_today: number; in_house: number }[] | null; error: Error | null }
  if (error) throw error
  const row = data?.[0]
  if (!row) return null
  return { arrivalsToday: Number(row.arrivals_today), departuresToday: Number(row.departures_today), inHouse: Number(row.in_house) }
}

export interface RoomReadinessCounts {
  toClean: number
  inProgress: number
  cleaned: number
  inspected: number
  total: number
}

// Returns null when the query itself fails (e.g. Housekeeping isn't
// entitled for this property, so RLS simply returns nothing useful) --
// the caller renders an honest "non disponibile" state rather than zeros.
export async function loadRoomReadiness(client: SupabaseClient, propertyId: string): Promise<RoomReadinessCounts | null> {
  const todayIso = new Date().toISOString().slice(0, 10)
  const { data, error } = await client
    .from('housekeeping_room_tasks')
    .select('status')
    .eq('property_id', propertyId)
    .eq('task_date', todayIso)
  if (error) return null
  const rows = (data ?? []) as { status: string }[]
  const counts: RoomReadinessCounts = { toClean: 0, inProgress: 0, cleaned: 0, inspected: 0, total: rows.length }
  for (const row of rows) {
    if (row.status === 'to_clean') counts.toClean += 1
    else if (row.status === 'in_progress') counts.inProgress += 1
    else if (row.status === 'cleaned') counts.cleaned += 1
    else if (row.status === 'inspected') counts.inspected += 1
  }
  return counts
}
