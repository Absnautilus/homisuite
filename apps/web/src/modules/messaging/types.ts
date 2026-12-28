// Direct messages (1:1) -- the one genuinely new concept the Messaggi
// module adds; channels reuse Housekeeping's own housekeeping_messages
// table (see ../housekeeping-ops/api.ts's listMyChannels/listChannelMessages
// /sendChannelMessage). See 20261228110000_housekeeping_messaging_hub_schema.sql.

export interface DirectMessage {
  id: string
  property_id: string
  sender_id: string
  recipient_id: string
  body: string
  created_at: string
  read_at: string | null
}

export interface DirectMessageCandidate {
  person_id: string
  name: string
  kind: 'core' | 'pin'
}

export interface DirectMessageConversation {
  other_person_id: string
  last_body: string
  last_created_at: string
  last_sender_id: string
  unread_count: number
}
