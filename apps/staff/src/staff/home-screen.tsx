import { useEffect, useState } from 'react'
import { Bell, ChevronRight, Wrench } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/lib/auth-context'
import { useLocale } from '@/lib/i18n/locale-context'
import { listOpenMaintenanceTickets, listTodayRoomTasks, listTodayStayBadges, subscribeToMaintenanceTickets, subscribeToRoomTasks, type StayBadge as StayBadgeValue } from '@/lib/staff-api'
import { roomStatusTone, ticketStatusTone } from '@/lib/status-colors'
import { StatusCircle, StatusPill } from '@/components/status-pill'
import { StayBadge } from '@/components/stay-badge'
import { LanguageToggle } from '@/components/language-toggle'
import { TextSizeToggle } from '@/components/text-size-toggle'
import type { MaintenanceTicket, RoomTask } from '@/lib/types'

function todayIso(): string {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

export function HomeScreen({ onOpenRoom, onOpenTicket }: { onOpenRoom: (id: string) => void; onOpenTicket: (id: string) => void }) {
  const { staff } = useAuth()
  const { t } = useLocale()
  const [rooms, setRooms] = useState<RoomTask[]>([])
  const [tickets, setTickets] = useState<MaintenanceTicket[]>([])
  const [stayBadges, setStayBadges] = useState<Map<string, StayBadgeValue>>(new Map())
  const [error, setError] = useState<string | null>(null)

  const showRooms = staff?.profile.department === 'housekeeping' || staff?.profile.role === 'admin'
  const showTickets = staff?.profile.department === 'maintenance' || staff?.profile.role === 'admin'

  useEffect(() => {
    if (!staff) return
    const propertyId = staff.property.id
    let active = true

    async function load() {
      try {
        setError(null)
        const [roomRows, ticketRows] = await Promise.all([
          showRooms ? listTodayRoomTasks(supabase, propertyId, todayIso()) : Promise.resolve([]),
          showTickets ? listOpenMaintenanceTickets(supabase, propertyId) : Promise.resolve([]),
        ])
        if (!active) return
        setRooms(roomRows)
        setTickets(ticketRows.filter((ticket) => ticket.status !== 'risolto'))
        // Best-effort only -- a failure here is a missing badge, not a
        // reason to hide the whole room list, so it's outside the main
        // try/catch's error path entirely.
        if (showRooms) {
          listTodayStayBadges(supabase, propertyId)
            .then((badges) => { if (active) setStayBadges(badges) })
            .catch(() => {})
        } else {
          setStayBadges(new Map())
        }
      } catch {
        if (active) setError(t('home.loadError'))
      }
    }
    void load()
    const unsubRooms = showRooms ? subscribeToRoomTasks(supabase, propertyId, () => void load()) : undefined
    const unsubTickets = showTickets ? subscribeToMaintenanceTickets(supabase, propertyId, () => void load()) : undefined
    return () => {
      active = false
      unsubRooms?.()
      unsubTickets?.()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [staff, showRooms, showTickets])

  if (!staff) return null
  const pendingCount = rooms.filter((r) => r.status !== 'inspected').length

  return (
    <div className="flex h-full flex-col overflow-y-auto">
      <div className="flex items-center gap-3 px-5 pt-6">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-accent text-sm font-extrabold text-accent-ink">
          {staff.profile.name.charAt(0).toUpperCase()}
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-base font-extrabold text-foreground">{t('login.unlockGreeting', { name: staff.profile.name })}</p>
          <p className="truncate text-xs text-muted">{staff.property.name}</p>
        </div>
        <TextSizeToggle align="right" />
        <LanguageToggle align="right" />
        <button type="button" aria-label="Notifiche" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-line bg-surface">
          <Bell size={17} />
        </button>
      </div>

      {error ? <p className="mx-5 mt-4 text-sm font-semibold text-bad-ink">{error}</p> : null}

      {showRooms ? (
        <>
          <div className="mx-5 mt-4 flex items-center gap-3 rounded-2xl bg-accent-soft px-5 py-4">
            <div className="text-2xl font-extrabold text-accent">{pendingCount}</div>
            <p className="text-sm font-semibold leading-tight text-accent">
              {pendingCount > 0 ? t('home.pendingRooms', { count: pendingCount }) : t('home.allRoomsDone')}
            </p>
          </div>

          <p className="mb-2 mt-5 px-5 text-xs font-bold tracking-wide text-muted">{t('home.roomsToday')}</p>
          <div className="flex flex-col gap-2 px-5">
            {rooms.length === 0 ? <p className="text-sm text-muted">{t('home.noRooms')}</p> : null}
            {rooms.map((room) => (
              <button
                key={room.id}
                type="button"
                onClick={() => onOpenRoom(room.id)}
                className="flex items-center gap-3 rounded-2xl border border-line bg-surface p-3 text-left"
              >
                <StatusCircle label={room.room_number} tone={roomStatusTone(room.status)} />
                <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
                  <StatusPill label={t(`status.${room.status}` as const)} tone={roomStatusTone(room.status)} />
                  {stayBadges.has(room.room_number) ? <StayBadge value={stayBadges.get(room.room_number)!} /> : null}
                </div>
                <ChevronRight size={18} className="shrink-0 text-muted" />
              </button>
            ))}
          </div>
        </>
      ) : null}

      {showTickets ? (
        <>
          <p className="mb-2 mt-6 px-5 text-xs font-bold tracking-wide text-muted">{t('home.myTickets')}</p>
          <div className="flex flex-col gap-2 px-5 pb-6">
            {tickets.length === 0 ? <p className="text-sm text-muted">{t('home.noTickets')}</p> : null}
            {tickets.map((ticket) => (
              <button
                key={ticket.id}
                type="button"
                onClick={() => onOpenTicket(ticket.id)}
                className="flex items-center gap-3 rounded-2xl border border-line bg-surface p-3 text-left"
              >
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-bad-bg text-bad-ink">
                  <Wrench size={16} />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-bold text-foreground">{ticket.title}</p>
                  <p className="truncate text-xs text-muted">{ticket.room_number ?? ticket.area}</p>
                </div>
                <StatusPill label={t(`status.${ticket.status}` as const)} tone={ticketStatusTone(ticket.status)} />
              </button>
            ))}
          </div>
        </>
      ) : null}

      <div className="pb-6" />
    </div>
  )
}
