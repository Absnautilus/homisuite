import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/lib/auth-context'
import { useLocale } from '@/lib/i18n/locale-context'
import {
  claimGuestRequest,
  completeGuestRequest,
  fetchRequestQueue,
  rejectGuestRequest,
  subscribeToRequestQueue,
  unrejectGuestRequest,
} from '@/lib/staff-api'
import { enqueueAction, flushQueue, getQueuedRequestIds, isNetworkError, type QueuedActionKind } from '@/lib/offline-queue'
import { requestStatusTone } from '@/lib/status-colors'
import { playAlertSound } from '@/lib/beep'
import { StatusCircle, StatusPill } from '@/components/status-pill'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/cn'
import type { GuestRequest } from '@/lib/types'

type Tab = 'new' | 'inProgress' | 'completed'

export function RequestsScreen() {
  const { staff } = useAuth()
  const { t, locale } = useLocale()
  const [requests, setRequests] = useState<GuestRequest[] | null>(null)
  const [tab, setTab] = useState<Tab>('new')
  const [loadError, setLoadError] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  // Requests with an action sitting in the local offline queue (lib/
  // offline-queue.ts), taken while this device couldn't reach the server --
  // rendered with a "waiting for connection" badge instead of their normal
  // action buttons, until flushQueue() clears them.
  const [queuedIds, setQueuedIds] = useState<Set<string>>(() => getQueuedRequestIds())
  // null until the first load resolves, so the very first page view never
  // chimes for requests that were already sitting there before this tab
  // was opened -- only genuinely new arrivals after that do.
  const knownIds = useRef<Set<string> | null>(null)

  const load = useCallback(async (hotelId: string) => {
    try {
      const rows = await fetchRequestQueue(supabase, hotelId)
      setLoadError(null)
      setRequests(rows)
      if (knownIds.current === null) {
        knownIds.current = new Set(rows.map((r) => r.id))
        return
      }
      let hasNew = false
      for (const row of rows) {
        if (row.status === 'requested' && !knownIds.current.has(row.id)) hasNew = true
        knownIds.current.add(row.id)
      }
      if (hasNew) playAlertSound()
    } catch {
      setLoadError(t('requests.loadError'))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (!staff) return
    const hotelId = staff.profile.hotel_id
    void load(hotelId)
    const unsubscribe = subscribeToRequestQueue(supabase, hotelId, () => void load(hotelId))
    return unsubscribe
  }, [staff, load])

  useEffect(() => {
    if (!staff) return
    const hotelId = staff.profile.hotel_id
    async function flushAndReload() {
      const touched = await flushQueue(supabase)
      setQueuedIds(getQueuedRequestIds())
      if (touched.length > 0) await load(hotelId)
    }
    void flushAndReload()
    const handler = () => void flushAndReload()
    window.addEventListener('online', handler)
    return () => window.removeEventListener('online', handler)
  }, [staff, load])

  if (!staff) return null

  async function runAction(id: string, kind: QueuedActionKind, staffId: string | null, action: () => Promise<void>) {
    setBusyId(id)
    setActionError(null)
    try {
      await action()
      await load(staff!.profile.hotel_id)
    } catch (error) {
      if (isNetworkError(error)) {
        enqueueAction(kind, id, staffId)
        setQueuedIds((prev) => new Set(prev).add(id))
      } else {
        setActionError(t('requests.actionError'))
      }
    } finally {
      setBusyId(null)
    }
  }

  async function onClaim(id: string) {
    setBusyId(id)
    setActionError(null)
    try {
      const claimed = await claimGuestRequest(supabase, id, staff!.profile.id)
      if (!claimed) setActionError(t('requests.claimedRace'))
      await load(staff!.profile.hotel_id)
    } catch (error) {
      if (isNetworkError(error)) {
        enqueueAction('claim', id, staff!.profile.id)
        setQueuedIds((prev) => new Set(prev).add(id))
      } else {
        setActionError(t('requests.actionError'))
      }
    } finally {
      setBusyId(null)
    }
  }

  const all = requests ?? []
  const pending = all.filter((r) => r.status === 'requested' && !r.rejected_by)
  const rejectedPending = all.filter((r) => r.status === 'requested' && r.rejected_by)
  const inProgress = all.filter((r) => r.status === 'in_progress')
  const completed = all
    .filter((r) => r.status === 'completed')
    .sort((a, b) => new Date(b.completed_at ?? b.created_at).getTime() - new Date(a.completed_at ?? a.created_at).getTime())

  const tabs: { key: Tab; label: string; count: number }[] = [
    { key: 'new', label: t('requests.tabNew'), count: pending.length },
    { key: 'inProgress', label: t('requests.tabInProgress'), count: inProgress.length },
    { key: 'completed', label: t('requests.tabCompleted'), count: 0 },
  ]
  const visibleRows = tab === 'new' ? [...pending, ...rejectedPending] : tab === 'inProgress' ? inProgress : completed

  function renderRow(request: GuestRequest) {
    const label = request.request_type_name_i18n?.[locale] ?? request.request_type_name
    const busy = busyId === request.id
    const queued = queuedIds.has(request.id)
    return (
      <div key={request.id} className="flex items-center gap-3 rounded-2xl border border-line bg-surface p-3">
        <StatusCircle label={request.room_number} tone={requestStatusTone(request.status)} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-bold text-foreground">{label}</p>
          {request.note ? <p className="truncate text-xs text-muted">{request.note}</p> : null}
          <div className="mt-1 flex flex-wrap items-center gap-1.5">
            {request.quantity ? <StatusPill label={t('requests.quantity', { count: request.quantity })} tone="prog" /> : null}
            {request.urgent ? <StatusPill label={t('requests.urgent')} tone="bad" /> : null}
            {request.rejected_by ? <StatusPill label={t('requests.rejectedByYou')} tone="wait" /> : null}
            {queued ? <StatusPill label={t('requests.queuedOffline')} tone="wait" /> : null}
          </div>
        </div>
        {queued ? null : (
          <div className="flex shrink-0 flex-col gap-1.5">
            {request.status === 'requested' && !request.rejected_by ? (
              <>
                <Button size="sm" disabled={busy} onClick={() => void onClaim(request.id)}>
                  {t('requests.claim')}
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={busy}
                  onClick={() => void runAction(request.id, 'reject', staff!.profile.id, () => rejectGuestRequest(supabase, request.id, staff!.profile.id))}
                >
                  {t('requests.reject')}
                </Button>
              </>
            ) : null}
            {request.status === 'requested' && request.rejected_by ? (
              <Button
                size="sm"
                variant="secondary"
                disabled={busy}
                onClick={() => void runAction(request.id, 'unreject', null, () => unrejectGuestRequest(supabase, request.id))}
              >
                {t('requests.unreject')}
              </Button>
            ) : null}
            {request.status === 'in_progress' ? (
              <Button
                size="sm"
                variant="success"
                disabled={busy}
                onClick={() => void runAction(request.id, 'complete', null, () => completeGuestRequest(supabase, request.id))}
              >
                {t('requests.complete')}
              </Button>
            ) : null}
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="flex h-full flex-col overflow-y-auto">
      <div className="flex items-center gap-3 px-5 pt-6">
        <h1 className="text-lg font-extrabold text-foreground">{t('nav.requests')}</h1>
      </div>

      <div className="mx-5 mt-4 flex gap-1 rounded-xl bg-surface-2 p-1">
        {tabs.map((tabItem) => (
          <button
            key={tabItem.key}
            type="button"
            onClick={() => setTab(tabItem.key)}
            className={cn(
              'flex-1 rounded-lg py-2 text-xs font-bold transition-colors',
              tab === tabItem.key ? 'bg-surface text-accent shadow-sm' : 'text-muted',
            )}
          >
            {tabItem.label}
            {tabItem.count > 0 ? ` (${tabItem.count})` : ''}
          </button>
        ))}
      </div>

      {loadError ? <p className="mx-5 mt-3 text-sm font-semibold text-bad-ink">{loadError}</p> : null}
      {actionError ? <p className="mx-5 mt-3 text-sm font-semibold text-bad-ink">{actionError}</p> : null}

      <div className="mt-4 flex flex-col gap-2 px-5 pb-8">
        {requests === null ? (
          <p className="text-sm text-muted">{t('common.loading')}</p>
        ) : visibleRows.length === 0 ? (
          <p className="text-sm text-muted">{t('requests.empty')}</p>
        ) : (
          visibleRows.map(renderRow)
        )}
      </div>
    </div>
  )
}
