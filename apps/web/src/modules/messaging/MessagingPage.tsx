import { useCallback, useEffect, useMemo, useState } from 'react'
import { Button } from '@homisuite/ui'
import { ArrowLeft, Hash, Plus, Send, X } from 'lucide-react'
import { PageState } from '../../components/PageState'
import { supabase } from '../../core/client'
import { useModuleRuntime } from '../../core/ModuleRuntimeContext'
import {
  getHousekeepingMessagesLastReadAt,
  listChannelMessages,
  listMyChannels,
  markHousekeepingMessagesRead,
  sendChannelMessage,
  subscribeToHousekeepingMessages,
} from '../housekeeping-ops/api'
import type { Department, HousekeepingMessage } from '../housekeeping-ops/types'
import {
  listDirectMessageCandidates,
  listDirectMessageConversations,
  listDirectMessagesWith,
  markDirectMessagesRead,
  sendDirectMessage,
  subscribeToDirectMessages,
} from './api'
import type { DirectMessage, DirectMessageCandidate, DirectMessageConversation } from './types'
import './messaging.css'

type Selection = { type: 'channel'; departmentId: string | null } | { type: 'dm'; personId: string }

function formatTime(iso: string): string {
  const date = new Date(iso)
  const now = new Date()
  const sameDay = date.toDateString() === now.toDateString()
  return sameDay
    ? date.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })
    : date.toLocaleDateString('it-IT', { day: '2-digit', month: '2-digit' })
}

function initials(name: string): string {
  return name.trim().split(/\s+/).map((part) => part[0]).slice(0, 2).join('').toUpperCase()
}

export function MessagingPage() {
  const runtime = useModuleRuntime()
  const propertyId = runtime.property?.id ?? null
  const myId = runtime.session?.user.id ?? null
  const myName = runtime.profile?.fullName ?? 'Staff'

  const [channels, setChannels] = useState<Department[]>([])
  const [conversations, setConversations] = useState<DirectMessageConversation[]>([])
  const [candidates, setCandidates] = useState<DirectMessageCandidate[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [selected, setSelected] = useState<Selection>({ type: 'channel', departmentId: null })
  // Mobile only (see messaging.css's media query) -- which pane shows on a
  // narrow screen, since list+thread stacked in one column read as a
  // confusing jumble rather than a real two-pane layout.
  const [mobileThreadOpen, setMobileThreadOpen] = useState(false)
  function openThread(next: Selection) {
    setSelected(next)
    setMobileThreadOpen(true)
  }
  const [channelMessages, setChannelMessages] = useState<HousekeepingMessage[]>([])
  const [dmMessages, setDmMessages] = useState<DirectMessage[]>([])
  const [threadLoading, setThreadLoading] = useState(false)
  const [lastReadAt, setLastReadAt] = useState<string | null>(null)
  const [body, setBody] = useState('')
  const [sending, setSending] = useState(false)
  const [newDmOpen, setNewDmOpen] = useState(false)

  const nameFor = useCallback(
    (personId: string) => candidates.find((c) => c.person_id === personId)?.name ?? 'Utente',
    [candidates],
  )

  const load = useCallback(async () => {
    if (!propertyId || !myId) return
    try {
      setError(null)
      const [nextChannels, nextConversations, nextCandidates, nextLastReadAt] = await Promise.all([
        listMyChannels(supabase, propertyId, myId),
        listDirectMessageConversations(supabase, propertyId),
        listDirectMessageCandidates(supabase, propertyId),
        getHousekeepingMessagesLastReadAt(supabase, propertyId, myId),
      ])
      setChannels(nextChannels)
      setConversations(nextConversations)
      setCandidates(nextCandidates)
      setLastReadAt(nextLastReadAt)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Impossibile caricare i messaggi.')
    } finally {
      setLoading(false)
    }
  }, [propertyId, myId])

  useEffect(() => { void load() }, [load])

  // Thread content for whatever's selected.
  useEffect(() => {
    if (!propertyId || !myId) return
    let cancelled = false
    setThreadLoading(true)
    async function run() {
      try {
        if (selected.type === 'channel') {
          const rows = await listChannelMessages(supabase, propertyId!, selected.departmentId)
          if (!cancelled) setChannelMessages(rows)
          await markHousekeepingMessagesRead(supabase, propertyId!, myId!)
          if (!cancelled) setLastReadAt(new Date().toISOString())
        } else {
          const rows = await listDirectMessagesWith(supabase, propertyId!, myId!, selected.personId)
          if (!cancelled) setDmMessages(rows)
          await markDirectMessagesRead(supabase, myId!, selected.personId)
          if (!cancelled) setConversations((prev) => prev.map((c) => (c.other_person_id === selected.personId ? { ...c, unread_count: 0 } : c)))
        }
      } catch (cause) {
        if (!cancelled) setError(cause instanceof Error ? cause.message : 'Impossibile caricare la conversazione.')
      } finally {
        if (!cancelled) setThreadLoading(false)
      }
    }
    void run()
    return () => { cancelled = true }
  }, [selected, propertyId, myId])

  // Realtime: new channel messages land in the open thread if they match,
  // and refresh unread state for the bell-less sidebar list otherwise.
  useEffect(() => {
    if (!propertyId) return
    return subscribeToHousekeepingMessages(supabase, propertyId, (message) => {
      const matchesOpenChannel = selected.type === 'channel' && (message.target_department_id ?? null) === selected.departmentId
      if (matchesOpenChannel) setChannelMessages((prev) => [message, ...prev])
    })
  }, [propertyId, selected])

  useEffect(() => {
    if (!propertyId || !myId) return
    return subscribeToDirectMessages(supabase, propertyId, (message) => {
      const otherId = message.sender_id === myId ? message.recipient_id : message.sender_id
      if (selected.type === 'dm' && selected.personId === otherId) {
        setDmMessages((prev) => [...prev, message])
      }
      setConversations((prev) => {
        const existing = prev.find((c) => c.other_person_id === otherId)
        const bump: DirectMessageConversation = {
          other_person_id: otherId,
          last_body: message.body,
          last_created_at: message.created_at,
          last_sender_id: message.sender_id,
          unread_count: message.sender_id === myId ? 0 : (selected.type === 'dm' && selected.personId === otherId ? 0 : (existing?.unread_count ?? 0) + 1),
        }
        return [bump, ...prev.filter((c) => c.other_person_id !== otherId)]
      })
    })
  }, [propertyId, myId, selected])

  async function onSend() {
    if (!propertyId || !myId || !body.trim()) return
    setSending(true)
    setError(null)
    try {
      if (selected.type === 'channel') {
        await sendChannelMessage(supabase, {
          propertyId,
          senderProfileId: myId,
          senderName: myName,
          senderDepartmentId: selected.departmentId,
          targetDepartmentId: selected.departmentId,
          body: body.trim(),
        })
      } else {
        await sendDirectMessage(supabase, { propertyId, recipientId: selected.personId, body: body.trim() })
        const sent = { id: crypto.randomUUID(), property_id: propertyId, sender_id: myId, recipient_id: selected.personId, body: body.trim(), created_at: new Date().toISOString(), read_at: null }
        setDmMessages((prev) => [...prev, sent])
        setConversations((prev) => {
          const bump: DirectMessageConversation = { other_person_id: selected.personId, last_body: sent.body, last_created_at: sent.created_at, last_sender_id: myId, unread_count: 0 }
          return [bump, ...prev.filter((c) => c.other_person_id !== selected.personId)]
        })
      }
      setBody('')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Impossibile inviare il messaggio.')
    } finally {
      setSending(false)
    }
  }

  const unreadChannels = useMemo(() => {
    if (!lastReadAt) return false
    return channelMessages.some((m) => m.created_at > lastReadAt && m.sender_profile_id !== myId)
  }, [channelMessages, lastReadAt, myId])

  const candidatesNotInConversation = useMemo(
    () => candidates.filter((c) => !conversations.some((conv) => conv.other_person_id === c.person_id)),
    [candidates, conversations],
  )

  if (!propertyId) return <PageState kind="loading" title="Caricamento Messaggi…" />

  return (
    <div className="page-stack">
      <div className="msg-page-head">
        <h1>Messaggi</h1>
        <p>Canali per reparto e messaggi diretti, condivisi con staff.homisuite.</p>
      </div>

      {error ? <div className="shell-alert error" role="alert">{error}<button type="button" onClick={() => void load()}>Riprova</button></div> : null}

      {loading ? (
        <PageState kind="loading" title="Caricamento Messaggi…" />
      ) : (
        <div className="msg-layout" data-mobile-view={mobileThreadOpen ? 'thread' : 'list'}>
          <div className="msg-list">
            <div className="msg-list-head-row">
              <span className="msg-list-section">Canali</span>
            </div>
            <button type="button" className={`msg-item${selected.type === 'channel' && selected.departmentId === null ? ' active' : ''}`} onClick={() => openThread({ type: 'channel', departmentId: null })}>
              <span className="msg-item-mk msg-item-mk-ch" style={{ background: 'var(--muted)' }}><Hash size={14} /></span>
              <span className="msg-item-body">
                <span className="msg-item-name">Tutti</span>
                <span className="msg-item-preview">A tutta la struttura</span>
              </span>
              {unreadChannels && selected.type === 'channel' && selected.departmentId === null ? null : null}
            </button>
            {channels.map((dept) => (
              <button type="button" key={dept.id} className={`msg-item${selected.type === 'channel' && selected.departmentId === dept.id ? ' active' : ''}`} onClick={() => openThread({ type: 'channel', departmentId: dept.id })}>
                <span className="msg-item-mk msg-item-mk-ch" style={{ background: 'var(--accent)' }}><Hash size={14} /></span>
                <span className="msg-item-body">
                  <span className="msg-item-name">{dept.name}</span>
                </span>
              </button>
            ))}
            {channels.length === 0 ? <p className="msg-empty-hint">Non appartieni a nessun reparto: chiedi a un manager di flaggarti in "Struttura e Team".</p> : null}

            <div className="msg-list-head-row">
              <span className="msg-list-section">Dirette</span>
              <button type="button" className="msg-new-dm-btn" title="Nuovo messaggio diretto" onClick={() => setNewDmOpen(true)}><Plus size={14} /></button>
            </div>
            {conversations.map((conv) => (
              <button type="button" key={conv.other_person_id} className={`msg-item${selected.type === 'dm' && selected.personId === conv.other_person_id ? ' active' : ''}`} onClick={() => openThread({ type: 'dm', personId: conv.other_person_id })}>
                <span className="msg-item-mk">{initials(nameFor(conv.other_person_id))}</span>
                <span className="msg-item-body">
                  <span className="msg-item-name">{nameFor(conv.other_person_id)}</span>
                  <span className="msg-item-preview">{conv.last_sender_id === myId ? 'Tu: ' : ''}{conv.last_body}</span>
                </span>
                <span className="msg-item-meta">
                  <span className="msg-item-time">{formatTime(conv.last_created_at)}</span>
                  {conv.unread_count > 0 ? <span className="msg-unread">{conv.unread_count}</span> : null}
                </span>
              </button>
            ))}
            {conversations.length === 0 ? <p className="msg-empty-hint">Nessuna diretta ancora. Usa + per iniziarne una.</p> : null}
          </div>

          <div className="msg-thread">
            {selected.type === 'channel' ? (
              <>
                <div className="msg-thread-head">
                  <button type="button" className="msg-mobile-back" aria-label="Torna alla lista" onClick={() => setMobileThreadOpen(false)}><ArrowLeft size={16} /></button>
                  <span className="msg-item-mk msg-item-mk-ch" style={{ background: selected.departmentId ? 'var(--accent)' : 'var(--muted)' }}><Hash size={15} /></span>
                  <div>
                    <div className="msg-thread-title">{selected.departmentId ? channels.find((d) => d.id === selected.departmentId)?.name : 'Tutti'}</div>
                    <div className="msg-thread-hint">{selected.departmentId ? 'Visibile a chi appartiene a questo reparto' : 'Visibile a tutta la struttura'}</div>
                  </div>
                </div>
                <div className="msg-thread-messages">
                  {threadLoading ? <p className="msg-empty-hint">Caricamento…</p> : channelMessages.length === 0 ? (
                    <p className="msg-empty-hint">Nessun messaggio in questo canale.</p>
                  ) : (
                    [...channelMessages].reverse().map((message) => (
                      <div key={message.id} className={`msg-bubble-row${message.sender_profile_id === myId ? ' mine' : ''}`}>
                        {message.sender_profile_id !== myId ? <div className="msg-from">{message.sender_name}{message.room_number ? <span className="msg-room-chip">Camera {message.room_number}</span> : null}</div> : null}
                        <div className="msg-bubble">{message.body}</div>
                        <div className="msg-time">{formatTime(message.created_at)}</div>
                      </div>
                    ))
                  )}
                </div>
              </>
            ) : (
              <>
                <div className="msg-thread-head">
                  <button type="button" className="msg-mobile-back" aria-label="Torna alla lista" onClick={() => setMobileThreadOpen(false)}><ArrowLeft size={16} /></button>
                  <span className="msg-item-mk">{initials(nameFor(selected.personId))}</span>
                  <div className="msg-thread-title">{nameFor(selected.personId)}</div>
                </div>
                <div className="msg-thread-messages">
                  {threadLoading ? <p className="msg-empty-hint">Caricamento…</p> : dmMessages.length === 0 ? (
                    <p className="msg-empty-hint">Nessun messaggio ancora. Scrivi qualcosa per iniziare.</p>
                  ) : (
                    dmMessages.map((message) => (
                      <div key={message.id} className={`msg-bubble-row${message.sender_id === myId ? ' mine' : ''}`}>
                        <div className="msg-bubble">{message.body}</div>
                        <div className="msg-time">{formatTime(message.created_at)}</div>
                      </div>
                    ))
                  )}
                </div>
              </>
            )}
            <div className="msg-composer">
              <input
                value={body}
                onChange={(e) => setBody(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter' && !sending && body.trim()) void onSend() }}
                placeholder={selected.type === 'channel' ? `Scrivi su #${selected.departmentId ? channels.find((d) => d.id === selected.departmentId)?.name ?? '' : 'Tutti'}…` : `Scrivi a ${nameFor(selected.type === 'dm' ? selected.personId : '')}…`}
              />
              <Button variant="primary" disabled={sending || !body.trim()} onClick={() => void onSend()}><Send size={15} /> Invia</Button>
            </div>
          </div>
        </div>
      )}

      {newDmOpen ? (
        <div className="msg-new-dm-backdrop" onClick={() => setNewDmOpen(false)}>
          <div className="msg-new-dm-modal" onClick={(e) => e.stopPropagation()}>
            <div className="msg-new-dm-head">
              <strong>Nuovo messaggio diretto</strong>
              <button type="button" onClick={() => setNewDmOpen(false)} aria-label="Chiudi"><X size={16} /></button>
            </div>
            <div className="msg-new-dm-list">
              {candidatesNotInConversation.length === 0 && candidates.length === 0 ? (
                <p className="msg-empty-hint">Nessun collega disponibile.</p>
              ) : (
                candidates.map((candidate) => (
                  <button
                    type="button"
                    key={candidate.person_id}
                    className="msg-new-dm-row"
                    onClick={() => { openThread({ type: 'dm', personId: candidate.person_id }); setNewDmOpen(false) }}
                  >
                    <span className="msg-item-mk">{initials(candidate.name)}</span>
                    <span>{candidate.name}</span>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}
