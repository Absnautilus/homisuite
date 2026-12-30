import type { SupabaseClient } from '@supabase/supabase-js'
import type { CreateHandoverEntryInput, HandoverEntry, HandoverStatus } from './types'

// Untyped SupabaseClient, same escape hatch every module's own api.ts uses
// (see specials/api.ts's own comment) -- the shared Database type doesn't
// know about handover_entries.

async function mutateOneOrThrow(client: SupabaseClient, idValue: string, changes: Record<string, unknown>): Promise<void> {
  const { data, error } = await client.from('handover_entries').update(changes).eq('id', idValue).select('id')
  if (error) throw error
  if (!data || data.length === 0) throw new Error('update on handover_entries affected no rows -- not found, or not permitted')
}

export async function listHandoverEntries(client: SupabaseClient, propertyId: string): Promise<HandoverEntry[]> {
  const { data, error } = await client
    .from('handover_entries')
    .select('*')
    .eq('property_id', propertyId)
    .order('status', { ascending: true })
    .order('created_at', { ascending: false })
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
