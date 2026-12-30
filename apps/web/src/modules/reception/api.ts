import type { SupabaseClient } from '@supabase/supabase-js'
import type {
  CreateHandoverEntryInput, CreateIncidentInput, CreateLostFoundItemInput, HandoverEntry, HandoverStatus, Incident, IncidentStatus,
  LostFoundItem, LostFoundStatus, RoomBoardRow, RoomException, RoomExceptionType, StayTimelineItem,
} from './types'

// Untyped SupabaseClient, same escape hatch every module's own api.ts uses
// (see specials/api.ts's own comment) -- the shared Database type doesn't
// know about handover_entries.

async function mutateOneOrThrow(client: SupabaseClient, idValue: string, changes: Record<string, unknown>): Promise<void> {
  const { data, error } = await client.from('handover_entries').update(changes).eq('id', idValue).select('id')
  if (error) throw error
  if (!data || data.length === 0) throw new Error('update on handover_entries affected no rows -- not found, or not permitted')
}

export async function listHandoverEntries(client: SupabaseClient, propertyId: string): Promise<HandoverEntry[]> {
  // author:profiles!handover_entries_author_id_fkey(full_name) -- who wrote
  // each note is auto-recorded (author_id) and shown on the row;
  // profiles_select's own RLS already lets anyone sharing an accessible
  // property read a co-worker's name. The FK is named explicitly because
  // handover_entries also references profiles via resolved_by, which
  // PostgREST's embed can't disambiguate on its own.
  const { data, error } = await client
    .from('handover_entries')
    .select('*, author:profiles!handover_entries_author_id_fkey(full_name)')
    .eq('property_id', propertyId)
    .order('sort_order', { ascending: true })
  if (error) throw error
  return data as HandoverEntry[]
}

export async function createHandoverEntry(client: SupabaseClient, propertyId: string, authorId: string | null, input: CreateHandoverEntryInput): Promise<void> {
  const { error } = await client.from('handover_entries').insert({ property_id: propertyId, author_id: authorId, ...input })
  if (error) throw error
}

export async function setHandoverStatus(client: SupabaseClient, id: string, status: HandoverStatus, resolvedBy: string | null): Promise<void> {
  await mutateOneOrThrow(client, id, {
    status,
    resolved_by: status === 'resolved' ? resolvedBy : null,
    resolved_at: status === 'resolved' ? new Date().toISOString() : null,
  })
}

export async function setHandoverPriority(client: SupabaseClient, id: string, priority: HandoverEntry['priority']): Promise<void> {
  await mutateOneOrThrow(client, id, { priority })
}

export async function setHandoverEntryType(client: SupabaseClient, id: string, entryType: HandoverEntry['entry_type']): Promise<void> {
  await mutateOneOrThrow(client, id, { entry_type: entryType })
}

export async function setHandoverTitle(client: SupabaseClient, id: string, title: string): Promise<void> {
  await mutateOneOrThrow(client, id, { title })
}

export async function setHandoverRoomNumber(client: SupabaseClient, id: string, roomNumber: string | null): Promise<void> {
  await mutateOneOrThrow(client, id, { room_number: roomNumber })
}

// Drag-reorder within one section (a department, or the "general" pinned
// group) renumbers that whole section 0..n-1 in one batch rather than
// computing fractional positions -- a section rarely holds more than a
// handful of open entries, so the simpler approach costs nothing in
// practice. orderedIds is that section's open entries in their new order.
export async function reorderHandoverEntries(client: SupabaseClient, orderedIds: string[]): Promise<void> {
  const results = await Promise.all(orderedIds.map((id, index) => client.from('handover_entries').update({ sort_order: index }).eq('id', id)))
  const failed = results.find((result) => result.error)
  if (failed?.error) throw failed.error
}

export async function deleteHandoverEntry(client: SupabaseClient, id: string): Promise<void> {
  const { error } = await client.from('handover_entries').delete().eq('id', id)
  if (error) throw error
}

export function subscribeToHandoverEntries(client: SupabaseClient, propertyId: string, onChange: () => void): () => void {
  const channel = client
    .channel(`reception-handover-${propertyId}-${crypto.randomUUID()}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'handover_entries', filter: `property_id=eq.${propertyId}` }, onChange)
    .subscribe()
  return () => {
    client.removeChannel(channel)
  }
}

export async function loadRoomBoard(client: SupabaseClient, propertyId: string): Promise<RoomBoardRow[]> {
  const { data, error } = await client.rpc('reception_room_board' as never, { p_property_id: propertyId } as never) as { data: RoomBoardRow[] | null; error: Error | null }
  if (error) throw error
  return data ?? []
}

export async function listRoomExceptions(client: SupabaseClient, propertyId: string): Promise<RoomException[]> {
  const todayIso = new Date().toISOString().slice(0, 10)
  const { data, error } = await client
    .from('room_exceptions')
    .select('*')
    .eq('property_id', propertyId)
    .eq('exception_date', todayIso)
    .eq('status', 'open')
  if (error) throw error
  return data as RoomException[]
}

export async function createRoomException(client: SupabaseClient, propertyId: string, authorId: string | null, roomNumber: string, exceptionType: RoomExceptionType, note: string | null): Promise<void> {
  const { error } = await client.from('room_exceptions').insert({
    property_id: propertyId, room_number: roomNumber, exception_type: exceptionType, note, created_by: authorId,
  })
  if (error) throw error
}

export async function resolveRoomException(client: SupabaseClient, id: string, resolvedBy: string | null): Promise<void> {
  const { data, error } = await client.from('room_exceptions').update({
    status: 'resolved', resolved_by: resolvedBy, resolved_at: new Date().toISOString(),
  }).eq('id', id).select('id')
  if (error) throw error
  if (!data || data.length === 0) throw new Error('update on room_exceptions affected no rows -- not found, or not permitted')
}

export function subscribeToRoomExceptions(client: SupabaseClient, propertyId: string, onChange: () => void): () => void {
  const channel = client
    .channel(`reception-room-exceptions-${propertyId}-${crypto.randomUUID()}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'room_exceptions', filter: `property_id=eq.${propertyId}` }, onChange)
    .subscribe()
  return () => {
    client.removeChannel(channel)
  }
}

// Same generic property->legacy hotel bridge every module's own
// getXLegacyHotelId wraps (see packages/core-sdk/src/dining.ts's own
// comment) -- called with 'reception' as the module slug, so it only
// resolves once Reception itself is entitled for this property.
export async function loadReceptionHotelId(client: SupabaseClient, propertyId: string): Promise<string | null> {
  const { data, error } = await client.rpc(
    'legacy_hotel_for_property' as never,
    { p_property_id: propertyId, p_module_slug: 'reception' } as never,
  ) as { data: string | null; error: Error | null }
  if (error) throw error
  return data ?? null
}

export async function loadStayTimeline(client: SupabaseClient, propertyId: string, stayId: string): Promise<StayTimelineItem[]> {
  const { data, error } = await client.rpc(
    'reception_stay_timeline' as never,
    { p_property_id: propertyId, p_stay_id: stayId } as never,
  ) as { data: StayTimelineItem[] | null; error: Error | null }
  if (error) throw error
  return data ?? []
}

export async function listIncidents(client: SupabaseClient, propertyId: string): Promise<Incident[]> {
  const { data, error } = await client
    .from('incidents')
    .select('*')
    .eq('property_id', propertyId)
    .order('status', { ascending: true })
    .order('created_at', { ascending: false })
  if (error) throw error
  return data as Incident[]
}

export async function createIncident(client: SupabaseClient, propertyId: string, reportedBy: string | null, input: CreateIncidentInput): Promise<void> {
  const { error } = await client.from('incidents').insert({ property_id: propertyId, reported_by: reportedBy, ...input })
  if (error) throw error
}

export async function setIncidentStatus(client: SupabaseClient, id: string, status: IncidentStatus, resolutionNote?: string | null): Promise<void> {
  const changes: Record<string, unknown> = { status }
  if (status === 'risolto' && resolutionNote) changes.resolution_note = resolutionNote
  if (status === 'chiuso') changes.closed_at = new Date().toISOString()
  const { data, error } = await client.from('incidents').update(changes).eq('id', id).select('id')
  if (error) throw error
  if (!data || data.length === 0) throw new Error('update on incidents affected no rows -- not found, or not permitted')
}

export function subscribeToIncidents(client: SupabaseClient, propertyId: string, onChange: () => void): () => void {
  const channel = client
    .channel(`reception-incidents-${propertyId}-${crypto.randomUUID()}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'incidents', filter: `property_id=eq.${propertyId}` }, onChange)
    .subscribe()
  return () => {
    client.removeChannel(channel)
  }
}

export async function listLostFoundItems(client: SupabaseClient, propertyId: string): Promise<LostFoundItem[]> {
  const { data, error } = await client
    .from('lost_found_items')
    .select('*')
    .eq('property_id', propertyId)
    .order('status', { ascending: true })
    .order('found_at', { ascending: false })
  if (error) throw error
  return data as LostFoundItem[]
}

export async function createLostFoundItem(client: SupabaseClient, propertyId: string, foundBy: string | null, input: CreateLostFoundItemInput): Promise<void> {
  const { error } = await client.from('lost_found_items').insert({ property_id: propertyId, found_by: foundBy, ...input })
  if (error) throw error
}

export async function setLostFoundStatus(client: SupabaseClient, id: string, status: LostFoundStatus, returnedTo?: string | null, returnedBy?: string | null): Promise<void> {
  const changes: Record<string, unknown> = { status }
  if (status === 'restituito') {
    changes.returned_to = returnedTo ?? null
    changes.returned_at = new Date().toISOString()
    changes.returned_by = returnedBy ?? null
  }
  const { data, error } = await client.from('lost_found_items').update(changes).eq('id', id).select('id')
  if (error) throw error
  if (!data || data.length === 0) throw new Error('update on lost_found_items affected no rows -- not found, or not permitted')
}

export function subscribeToLostFoundItems(client: SupabaseClient, propertyId: string, onChange: () => void): () => void {
  const channel = client
    .channel(`reception-lost-found-${propertyId}-${crypto.randomUUID()}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'lost_found_items', filter: `property_id=eq.${propertyId}` }, onChange)
    .subscribe()
  return () => {
    client.removeChannel(channel)
  }
}
