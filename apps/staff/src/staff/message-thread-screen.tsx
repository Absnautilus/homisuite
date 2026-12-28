import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, Hash, Send } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/lib/auth-context'
import { useLocale } from '@/lib/i18n/locale-context'
import {
  listChannelMessages,
  listDirectMessageCandidates,
  listDirectMessagesWith,
  listMyChannels,
  markDirectMessagesRead,
  sendChannelMessage,
  sendDirectMessage,
  subscribeToDirectMessages,
  subscribeToHousekeepingMessages,
  type HousekeepingMessage,
} from '@/lib/staff-api'
import type { Department, DirectMessage } from '@/lib/types'
import type { ThreadSelector } from '@/staff/messaging-screen'

function initials(name: string): string {
  return name.trim().split(/\s+/).map((part) => part[0]).slice(0, 2).join('').toUpperCase()
}

function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })
}

export function MessageThreadScreen({ thread, onBack }: { thread: ThreadSelector; onBack: () => void }) {
  const { staff } = useAuth()
  const { t } = useLocale()
  const [channelMessages, setChannelMessages] = useState<HousekeepingMessage[]>([])
  const [dmMessages, setDmMessages] = useState<DirectMessage[]>([])
  const [otherName, setOtherName] = useState<string>('')
  const [channelName, setChannelName] = useState<string>('')
  const [loading, setLoading] = useState(true)
  const [body, setBody] = useState('')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const scrollRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!staff) return
    let cancelled = false
    setLoading(true)
    async function load() {
      try {
        if (thread.type === 'channel') {
          const [rows, channels] = await Promise.all([
            listChannelMessages(supabase, staff!.property.id, thread.departmentId),
            thread.departmentId ? listMyChannels(supabase, staff!.profile.id) : Promise.resolve<Department[]>([]),
          ])
          if (cancelled) return
          setChannelMessages(rows)
          setChannelName(thread.departmentId ? channels.find((d) => d.id === thread.departmentId)?.name ?? '' : t('messages.everyone'))
        } else {
          const [rows, candidates] = await Promise.all([
            listDirectMessagesWith(supabase, staff!.property.id, staff!.profile.authUserId, thread.personId),
            listDirectMessageCandidates(supabase, staff!.property.id),
          ])
          if (cancelled) return
          setDmMessages(rows)
          setOtherName(candidates.find((c) => c.person_id === thread.personId)?.name ?? t('messages.unknownPerson'))
          await markDirectMessagesRead(supabase, staff!.profile.authUserId, thread.personId)
        }
      } catch (cause) {
        if (!cancelled) setError(cause instanceof Error ? cause.message : t('messages.loadError'))
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    void load()
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [staff, thread.type, thread.type === 'channel' ? thread.departmentId : thread.personId])

  useEffect(() => {
    if (!staff) return
    if (thread.type !== 'channel') return
    return subscribeToHousekeepingMessages(supabase, staff.property.id, (message) => {
      if ((message.target_department_id ?? null) === thread.departmentId) setChannelMessages((prev) => [message, ...prev])
    })
  }, [staff, thread])

  useEffect(() => {
    if (!staff) return
    if (thread.type !== 'dm') return
    return subscribeToDirectMessages(supabase, staff.property.id, (message) => {
      const otherId = message.sender_id === staff.profile.authUserId ? message.recipient_id : message.sender_id
      if (otherId === thread.personId) setDmMessages((prev) => [...prev, message])
    })
  }, [staff, thread])

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight })
  }, [channelMessages, dmMessages])

  async function onSend() {
    if (!staff || !body.trim()) return
    setSending(true)
    setError(null)
    try {
      if (thread.type === 'channel') {
        await sendChannelMessage(supabase, {
          propertyId: staff.property.id,
          senderProfileId: staff.profile.authUserId,
          senderName: staff.profile.name,
          departmentId: thread.departmentId,
          body: body.trim(),
        })
      } else {
        await sendDirectMessage(supabase, { propertyId: staff.property.id, senderId: staff.profile.authUserId, recipientId: thread.personId, body: body.trim() })
        setDmMessages((prev) => [...prev, { id: crypto.randomUUID(), sender_id: staff.profile.authUserId, recipient_id: thread.personId, body: body.trim(), created_at: new Date().toISOString(), read_at: null }])
      }
      setBody('')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('messages.sendError'))
    } finally {
      setSending(false)
    }
  }

  const title = thread.type === 'channel' ? channelName : otherName

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-3 px-5 pt-6">
        <button type="button" aria-label={t('messages.back')} onClick={onBack} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-line bg-surface">
          <ArrowLeft size={18} />
        </button>
        {thread.type === 'channel' ? (
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent"><Hash size={16} /></div>
        ) : (
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-accent text-xs font-extrabold text-accent-ink">{title ? initials(title) : ''}</div>
        )}
        <p className="min-w-0 flex-1 truncate text-base font-extrabold text-foreground">{title}</p>
      </div>

      {error ? <p className="mx-5 mt-3 text-sm font-semibold text-bad-ink">{error}</p> : null}

      <div ref={scrollRef} className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-5 py-4">
        {loading ? (
          <p className="text-sm text-muted">{t('common.loading')}</p>
        ) : thread.type === 'channel' ? (
          channelMessages.length === 0 ? (
            <p className="text-sm text-muted">{t('messages.noMessages')}</p>
          ) : (
            [...channelMessages].reverse().map((message) => (
              <div key={message.id} className={`flex max-w-[80%] flex-col gap-1 ${message.sender_profile_id === staff?.profile.authUserId ? 'ml-auto items-end' : ''}`}>
                {message.sender_profile_id !== staff?.profile.authUserId ? (
                  <p className="text-xs font-bold text-accent">
                    {message.sender_name}
                    {message.room_number ? <span className="ml-1.5 rounded-full bg-accent-soft px-1.5 py-0.5 text-[0.6rem] font-bold text-accent">{t('messages.room', { room: message.room_number })}</span> : null}
                  </p>
                ) : null}
                <div className={`rounded-2xl px-3.5 py-2 text-sm ${message.sender_profile_id === staff?.profile.authUserId ? 'rounded-br-md bg-accent text-accent-ink' : 'rounded-bl-md border border-line bg-surface text-foreground'}`}>
                  {message.body}
                </div>
                <p className="text-[0.65rem] text-muted">{formatTime(message.created_at)}</p>
              </div>
            ))
          )
        ) : dmMessages.length === 0 ? (
          <p className="text-sm text-muted">{t('messages.noMessages')}</p>
        ) : (
          dmMessages.map((message) => (
            <div key={message.id} className={`flex max-w-[80%] flex-col gap-1 ${message.sender_id === staff?.profile.authUserId ? 'ml-auto items-end' : ''}`}>
              <div className={`rounded-2xl px-3.5 py-2 text-sm ${message.sender_id === staff?.profile.authUserId ? 'rounded-br-md bg-accent text-accent-ink' : 'rounded-bl-md border border-line bg-surface text-foreground'}`}>
                {message.body}
              </div>
              <p className="text-[0.65rem] text-muted">{formatTime(message.created_at)}</p>
            </div>
          ))
        )}
      </div>

      <div className="flex items-center gap-2 border-t border-line px-4 py-3">
        <input
          value={body}
          onChange={(e) => setBody(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !sending && body.trim()) void onSend() }}
          placeholder={t('messages.writePlaceholder')}
          className="min-w-0 flex-1 rounded-full border border-line bg-surface px-4 py-2.5 text-sm outline-none"
        />
        <button
          type="button"
          disabled={sending || !body.trim()}
          onClick={() => void onSend()}
          aria-label={t('messages.send')}
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-accent text-accent-ink disabled:opacity-40"
        >
          <Send size={17} />
        </button>
      </div>
    </div>
  )
}
