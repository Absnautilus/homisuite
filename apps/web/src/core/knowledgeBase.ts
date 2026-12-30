import type { SupabaseClient } from '@supabase/supabase-js'

// The hotel's own facts (services, hours, policies, FAQs) -- originally
// Smart Inbox-only, promoted to a Platform-level concept (see its own
// migration's comment). Smart Inbox's own api.ts re-exports these instead
// of duplicating the queries, same extraction pattern as core/stayLink.ts.

export type KnowledgeCategory = 'arrivo_partenza' | 'servizi' | 'regole_prezzi' | 'altro'

export const KNOWLEDGE_CATEGORY_LABELS: Record<KnowledgeCategory, string> = {
  arrivo_partenza: 'Arrivo e partenza',
  servizi: 'Servizi',
  regole_prezzi: 'Regole e prezzi',
  altro: 'Altro',
}

export interface KnowledgeEntry {
  id: string
  title: string
  content: string
  active: boolean
  sort_order: number
  category: KnowledgeCategory
  assistant_note: string
  updated_at: string
}

export async function listKnowledge(client: SupabaseClient, propertyId: string): Promise<KnowledgeEntry[]> {
  const { data, error } = await client
    .from('smart_inbox_knowledge_entries')
    .select('id, title, content, active, sort_order, category, assistant_note, updated_at')
    .eq('property_id', propertyId)
    .order('sort_order')
    .order('created_at')
  if (error) throw error
  return (data ?? []) as KnowledgeEntry[]
}

export async function createKnowledge(client: SupabaseClient, propertyId: string, entry: Pick<KnowledgeEntry, 'title' | 'content' | 'category' | 'assistant_note'> & { sort_order: number }): Promise<void> {
  const { error } = await client.from('smart_inbox_knowledge_entries').insert({ property_id: propertyId, ...entry })
  if (error) throw error
}

export async function updateKnowledge(client: SupabaseClient, id: string, changes: Partial<Pick<KnowledgeEntry, 'title' | 'content' | 'active' | 'sort_order' | 'category' | 'assistant_note'>>): Promise<void> {
  const { data, error } = await client.from('smart_inbox_knowledge_entries').update(changes).eq('id', id).select('id')
  if (error) throw error
  if (!data || data.length === 0) throw new Error('forbidden')
}

export async function deleteKnowledge(client: SupabaseClient, id: string): Promise<void> {
  const { data, error } = await client.from('smart_inbox_knowledge_entries').delete().eq('id', id).select('id')
  if (error) throw error
  if (!data || data.length === 0) throw new Error('forbidden')
}
