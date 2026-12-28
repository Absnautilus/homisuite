import { useCallback, useEffect, useState } from 'react'
import { ArrowLeft, Hash, Plus } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/lib/auth-context'
import { useLocale } from '@/lib/i18n/locale-context'
import {
  listDirectMessageCandidates,
  listDirectMessageConversations,
  listMyChannels,
} from '@/lib/staff-api'
import type { Department, DirectMessageCandidate, DirectMessageConversation } from '@/lib/types'

export type ThreadSelector = { type: 'channel'; departmentId: string | null } | { type: 'dm'; personId: string }

function initials(name: string): string {
  return name.trim().split(/\s+/).map((part) => part[0]).slice(0, 2).join('').toUpperCase()
}

function formatTime(iso: string): string {
  const date = new Date(iso)
  const now = new Date()
  const sameDay = date.toDateString() === now.toDateString()
  return sameDay
    ? date.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })
    : date.toLocaleDateString('it-IT', { day: '2-digit', month: '2-digit' })
}

export function MessagingScreen({ onOpenThread }: { onOpenThread: (thread: ThreadSelector) => void }) {
  const { staff } = useAuth()
  const { t } = useLocale()
  const [channels, setChannels] = useState<Department[]>([])
  const [conversations, setConversations] = useState<DirectMessageConversation[]>([])
  const [candidates, setCandidates] = useState<DirectMessageCandidate[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [picking, setPicking] = useState(false)

  const nameFor = useCallback(
    (personId: string) => candidates.find((c) => c.person_id === personId)?.name ?? t('messages.unknownPerson'),
    [candidates, t],
  )

  useEffect(() => {
    if (!staff) return
    let cancelled = false
    async function load() {
      try {
        const [nextChannels, nextConversations, nextCandidates] = await Promise.all([
          listMyChannels(supabase, staff!.profile.id),
          listDirectMessageConversations(supabase, staff!.property.id),
          listDirectMessageCandidates(supabase, staff!.property.id),
        ])
        if (cancelled) return
        setChannels(nextChannels)
        setConversations(nextConversations)
        setCandidates(nextCandidates)
      } catch (cause) {
        if (!cancelled) setError(cause instanceof Error ? cause.message : t('messages.loadError'))
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    void load()
    return () => { cancelled = true }
  }, [staff, t])

  if (!staff) return null

  if (picking) {
    return (
      <div className="flex h-full flex-col overflow-y-auto">
        <div className="flex items-center gap-3 px-5 pt-6">
          <button type="button" aria-label={t('messages.back')} onClick={() => setPicking(false)} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-line bg-surface">
            <ArrowLeft size={18} />
          </button>
          <p className="text-base font-extrabold text-foreground">{t('messages.newDirect')}</p>
        </div>
        <div className="flex flex-col gap-2 px-5 pt-4">
          {candidates.length === 0 ? (
            <p className="text-sm text-muted">{t('messages.noCandidates')}</p>
          ) : (
            candidates.map((candidate) => (
              <button
                type="button"
                key={candidate.person_id}
                onClick={() => { setPicking(false); onOpenThread({ type: 'dm', personId: candidate.person_id }) }}
                className="flex items-center gap-3 rounded-2xl border border-line bg-surface p-3 text-left"
              >
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-accent text-sm font-extrabold text-accent-ink">
                  {initials(candidate.name)}
                </div>
                <p className="truncate text-sm font-bold text-foreground">{candidate.name}</p>
              </button>
            ))
          )}
        </div>
      </div>
    )
  }

  return (
    <div className="flex h-full flex-col overflow-y-auto">
      <div className="flex items-center gap-3 px-5 pt-6">
        <p className="flex-1 text-base font-extrabold text-foreground">{t('messages.title')}</p>
      </div>

      {error ? <p className="mx-5 mt-4 text-sm font-semibold text-bad-ink">{error}</p> : null}

      {loading ? (
        <p className="mx-5 mt-6 text-sm text-muted">{t('common.loading')}</p>
      ) : (
        <>
          <div className="flex flex-col gap-2 px-5 pt-5">
            <p className="text-xs font-bold uppercase tracking-wide text-muted">{t('messages.channels')}</p>
            <button
              type="button"
              onClick={() => onOpenThread({ type: 'channel', departmentId: null })}
              className="flex items-center gap-3 rounded-2xl border border-line bg-surface p-3 text-left"
            >
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-muted/20 text-muted">
                <Hash size={18} />
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-bold text-foreground">{t('messages.everyone')}</p>
                <p className="truncate text-xs text-muted">{t('messages.everyoneHint')}</p>
              </div>
            </button>
            {channels.map((dept) => (
              <button
                type="button"
                key={dept.id}
                onClick={() => onOpenThread({ type: 'channel', departmentId: dept.id })}
                className="flex items-center gap-3 rounded-2xl border border-line bg-surface p-3 text-left"
              >
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent">
                  <Hash size={18} />
                </div>
                <p className="truncate text-sm font-bold text-foreground">{dept.name}</p>
              </button>
            ))}
            {channels.length === 0 ? <p className="text-sm text-muted">{t('messages.noChannels')}</p> : null}
          </div>

          <div className="flex items-center justify-between px-5 pt-6">
            <p className="text-xs font-bold uppercase tracking-wide text-muted">{t('messages.direct')}</p>
            <button
              type="button"
              aria-label={t('messages.newDirect')}
              onClick={() => setPicking(true)}
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-accent text-accent-ink"
            >
              <Plus size={15} />
            </button>
          </div>
          <div className="flex flex-col gap-2 px-5 pb-6 pt-2">
            {conversations.length === 0 ? (
              <p className="text-sm text-muted">{t('messages.noConversations')}</p>
            ) : (
              conversations.map((conv) => (
                <button
                  type="button"
                  key={conv.other_person_id}
                  onClick={() => onOpenThread({ type: 'dm', personId: conv.other_person_id })}
                  className="flex items-center gap-3 rounded-2xl border border-line bg-surface p-3 text-left"
                >
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-accent text-sm font-extrabold text-accent-ink">
                    {initials(nameFor(conv.other_person_id))}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-bold text-foreground">{nameFor(conv.other_person_id)}</p>
                    <p className="truncate text-xs text-muted">{conv.last_sender_id === staff.profile.authUserId ? `${t('messages.you')}: ` : ''}{conv.last_body}</p>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <p className="text-[0.65rem] text-muted">{formatTime(conv.last_created_at)}</p>
                    {conv.unread_count > 0 ? (
                      <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-accent px-1 text-[0.6rem] font-extrabold text-accent-ink">{conv.unread_count}</span>
                    ) : null}
                  </div>
                </button>
              ))
            )}
          </div>
        </>
      )}
    </div>
  )
}

