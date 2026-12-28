import type { SupabaseClient } from '@supabase/supabase-js'
import type { DirectMessage, DirectMessageCandidate, DirectMessageConversation } from './types'

export async function listDirectMessageCandidates(client: SupabaseClient, propertyId: string): Promise<DirectMessageCandidate[]> {
  const { data, error } = await client.rpc('direct_message_candidates', { p_property_id: propertyId })
  if (error) throw error
  return (data ?? []) as DirectMessageCandidate[]
}

export async function listDirectMessageConversations(client: SupabaseClient, propertyId: string): Promise<DirectMessageConversation[]> {
  const { data, error } = await client.rpc('direct_message_conversations', { p_property_id: propertyId })
  if (error) throw error
  return (data ?? []) as DirectMessageConversation[]
}

export async function listDirectMessagesWith(client: SupabaseClient, propertyId: string, myId: string, otherPersonId: string, limit = 200): Promise<DirectMessage[]> {
  const { data, error } = await client
    .from('direct_messages')
    .select('*')
    .eq('property_id', propertyId)
    .or(`and(sender_id.eq.${myId},recipient_id.eq.${otherPersonId}),and(sender_id.eq.${otherPersonId},recipient_id.eq.${myId})`)
    .order('created_at', { ascending: true })
    .limit(limit)
  if (error) throw error
  return (data ?? []) as DirectMessage[]
}

export async function sendDirectMessage(client: SupabaseClient, params: { propertyId: string; recipientId: string; body: string }): Promise<void> {
  const { data: userData } = await client.auth.getUser()
  const senderId = userData.user?.id
  if (!senderId) throw new Error('Non autenticato.')
  const { error } = await client.from('direct_messages').insert({
    property_id: params.propertyId,
    sender_id: senderId,
    recipient_id: params.recipientId,
    body: params.body,
  })
  if (error) throw error
}

export async function markDirectMessagesRead(client: SupabaseClient, myId: string, otherPersonId: string): Promise<void> {
  const { error } = await client
    .from('direct_messages')
    .update({ read_at: new Date().toISOString() })
    .eq('sender_id', otherPersonId)
    .eq('recipient_id', myId)
    .is('read_at', null)
  if (error) throw error
}

export function subscribeToDirectMessages(client: SupabaseClient, propertyId: string, onMessage: (message: DirectMessage) => void): () => void {
  const channel = client
    .channel(`core-direct-messages-${propertyId}-${crypto.randomUUID()}`)
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'direct_messages', filter: `property_id=eq.${propertyId}` }, (payload) => onMessage(payload.new as DirectMessage))
    .subscribe()
  return () => {
    client.removeChannel(channel)
  }
}
