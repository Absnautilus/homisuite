import type { SupabaseClient } from '@supabase/supabase-js'

// Hotel Core tables (stays/rooms): untyped client, RLS (core.stays.read)
// decides visibility -- a module without Hotel Core access simply gets no
// results, never an error. Shared by every module that lets staff manually
// link one of its own records to a stay (Smart Inbox conversations,
// Transfer bookings, and -- per the Reception audit -- Dining/Experiences/
// Specials reservations too, once they build the same picker).
export interface LinkedStay {
  id: string
  guest_last_name: string
  check_in_at: string
  check_out_at: string
  room_number: string
}

type StayRow = { id: string; guest_last_name: string; check_in_at: string; check_out_at: string; rooms: { room_number: string } | { room_number: string }[] | null }

function toLinkedStay(row: StayRow): LinkedStay {
  const room = Array.isArray(row.rooms) ? row.rooms[0] : row.rooms
  return { id: row.id, guest_last_name: row.guest_last_name, check_in_at: row.check_in_at, check_out_at: row.check_out_at, room_number: room?.room_number ?? '?' }
}

export async function loadLinkedStay(client: SupabaseClient, stayId: string): Promise<LinkedStay | null> {
  const { data, error } = await client
    .from('stays')
    .select('id, guest_last_name, check_in_at, check_out_at, rooms(room_number)')
    .eq('id', stayId)
    .maybeSingle()
  if (error) throw error
  return data ? toLinkedStay(data as unknown as StayRow) : null
}

// Stays of this hotel whose surname matches, most recent check-in first.
export async function searchStays(client: SupabaseClient, hotelId: string, query: string, limit = 15): Promise<LinkedStay[]> {
  if (!query.trim()) return []
  const { data, error } = await client
    .from('stays')
    .select('id, guest_last_name, check_in_at, check_out_at, rooms(room_number)')
    .eq('hotel_id', hotelId)
    .ilike('guest_last_name', `%${query.trim()}%`)
    .order('check_in_at', { ascending: false })
    .limit(limit)
  if (error) throw error
  return ((data ?? []) as unknown as StayRow[]).map(toLinkedStay)
}
