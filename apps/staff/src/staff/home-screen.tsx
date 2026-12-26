import { useEffect, useState } from 'react'
import { Bell, ChevronRight, LifeBuoy, Package, Wrench } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/lib/auth-context'
import { useLocale } from '@/lib/i18n/locale-context'
import {
  listLowStockItems,
  listOpenMaintenanceTickets,
  listTodayRoomTasks,
  listTodayStayBadges,
  sendRestockRequest,
  subscribeToHelpRequests,
  subscribeToInventoryItems,
  subscribeToMaintenanceTickets,
  subscribeToRestockRequests,
  subscribeToRoomTasks,
  type HelpRequestPayload,
  type LowStockItem,
  type RestockRequestPayload,
  type StayBadge as StayBadgeValue,
} from '@/lib/staff-api'
import { playAlertSound } from '@/lib/beep'
import { roomStatusTone, ticketStatusTone } from '@/lib/status-colors'
import { StatusCircle, StatusPill } from '@/components/status-pill'
import { StayBadge } from '@/components/stay-badge'
import { Button } from '@/components/ui/button'
import { LanguageToggle } from '@/components/language-toggle'
import { TextSizeToggle } from '@/components/text-size-toggle'
import type { MaintenanceTicket, RoomTask } from '@/lib/types'

function todayIso(): string {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

// Floor/wing grouping, UI-only per the housekeeping-ops UX proposal's phase
// 1: no new column, just the room_number's own digits read differently --
// everything but its last two characters ("101" -> "1", "1203" -> "12").
// listTodayRoomTasks already orders by room_number, so rooms sharing a
// floor key arrive already contiguous; this only has to notice where the
// key changes, never re-sort.
function floorKeyFor(roomNumber: string): string {
  const trimmed = roomNumber.trim()
  return trimmed.length > 2 ? trimmed.slice(0, -2) : trimmed.slice(0, 1)
}

interface RoomGroup {
  floor: string
  rooms: RoomTask[]
}

function groupRoomsByFloor(rooms: RoomTask[]): RoomGroup[] {
  const groups: RoomGroup[] = []
  for (const room of rooms) {
    const floor = floorKeyFor(room.room_number)
    const current = groups[groups.length - 1]
    if (current && current.floor === floor) current.rooms.push(room)
    else groups.push({ floor, rooms: [room] })
  }
  return groups
}

export function HomeScreen({ onOpenRoom, onOpenTicket }: { onOpenRoom: (id: string) => void; onOpenTicket: (id: string) => void }) {
  const { staff } = useAuth()
  const { t } = useLocale()
  const [rooms, setRooms] = useState<RoomTask[]>([])
  const [tickets, setTickets] = useState<MaintenanceTicket[]>([])
  const [stayBadges, setStayBadges] = useState<Map<string, StayBadgeValue>>(new Map())
  const [error, setError] = useState<string | null>(null)
  const [helpAlert, setHelpAlert] = useState<HelpRequestPayload | null>(null)
  const [lowStockItems, setLowStockItems] = useState<LowStockItem[]>([])
  const [restockAlert, setRestockAlert] = useState<RestockRequestPayload | null>(null)
  const [restockSentIds, setRestockSentIds] = useState<Set<string>>(new Set())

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

  // housekeeping-ops UX proposal, phase 3: read-only, same showRooms gate
  // as the room list above -- a housekeeping concern, not a maintenance one.
  useEffect(() => {
    if (!staff || !showRooms) return
    const propertyId = staff.property.id
    let active = true
    function load() {
      listLowStockItems(supabase, propertyId)
        .then((items) => { if (active) setLowStockItems(items) })
        .catch(() => {})
    }
    load()
    const unsubscribe = subscribeToInventoryItems(supabase, propertyId, load)
    return () => {
      active = false
      unsubscribe()
    }
  }, [staff, showRooms])

  useEffect(() => {
    if (!staff || !showRooms) return
    const unsubscribe = subscribeToRestockRequests(supabase, staff.property.id, (payload) => {
      playAlertSound()
      setRestockAlert(payload)
    })
    return unsubscribe
  }, [staff, showRooms])

  useEffect(() => {
    if (!restockAlert) return
    const timer = window.setTimeout(() => setRestockAlert(null), 15000)
    return () => window.clearTimeout(timer)
  }, [restockAlert])

  async function onSendRestock(item: LowStockItem) {
    if (!staff) return
    try {
      await sendRestockRequest(supabase, staff.property.id, { itemName: item.name, staffName: staff.profile.name })
      setRestockSentIds((prev) => new Set(prev).add(item.id))
    } catch {
      // best-effort, same posture as the help request: the item stays in
      // the list and the button stays tappable, so a failed send is just
      // retried by tapping again
    }
  }

  // housekeeping-ops UX proposal, phase 1: "Serve aiuto" reaches whoever's
  // home screen is open and idle -- a manager's included, since showRooms
  // is also true for role 'admin'. The sender's own screen never gets this
  // (broadcast excludes the sender by default), so no self-alert guard is
  // needed here.
  useEffect(() => {
    if (!staff || !showRooms) return
    const unsubscribe = subscribeToHelpRequests(supabase, staff.property.id, (payload) => {
      playAlertSound()
      setHelpAlert(payload)
    })
    return unsubscribe
  }, [staff, showRooms])

  useEffect(() => {
    if (!helpAlert) return
    const timer = window.setTimeout(() => setHelpAlert(null), 15000)
    return () => window.clearTimeout(timer)
  }, [helpAlert])

  if (!staff) return null
  const pendingCount = rooms.filter((r) => r.status !== 'inspected').length
  const roomGroups = groupRoomsByFloor(rooms)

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

      {helpAlert ? (
        <button
          type="button"
          onClick={() => setHelpAlert(null)}
          className="mx-5 mt-4 flex items-center gap-3 rounded-2xl bg-bad-bg px-5 py-4 text-left"
        >
          <LifeBuoy size={20} className="shrink-0 text-bad-ink" />
          <p className="text-sm font-semibold leading-tight text-bad-ink">
            {t('home.helpAlert', { room: helpAlert.roomNumber, name: helpAlert.staffName })}
          </p>
        </button>
      ) : null}

      {restockAlert ? (
        <button
          type="button"
          onClick={() => setRestockAlert(null)}
          className="mx-5 mt-4 flex items-center gap-3 rounded-2xl bg-accent-soft px-5 py-4 text-left"
        >
          <Package size={20} className="shrink-0 text-accent" />
          <p className="text-sm font-semibold leading-tight text-accent">
            {t('home.restockAlert', { item: restockAlert.itemName, name: restockAlert.staffName })}
          </p>
        </button>
      ) : null}

      {showRooms ? (
        <>
          <div className="mx-5 mt-4 flex items-center gap-3 rounded-2xl bg-accent-soft px-5 py-4">
            <div className="text-2xl font-extrabold text-accent">{pendingCount}</div>
            <p className="text-sm font-semibold leading-tight text-accent">
              {pendingCount > 0 ? t('home.pendingRooms', { count: pendingCount }) : t('home.allRoomsDone')}
            </p>
          </div>

          <p className="mb-2 mt-5 px-5 text-xs font-bold tracking-wide text-muted">{t('home.roomsToday')}</p>
          <div className="flex flex-col gap-4 px-5">
            {rooms.length === 0 ? <p className="text-sm text-muted">{t('home.noRooms')}</p> : null}
            {roomGroups.map((group) => (
              <div key={group.floor} className="flex flex-col gap-2">
                {roomGroups.length > 1 ? <p className="text-xs font-bold tracking-wide text-muted">{t('home.floorLabel', { floor: group.floor })}</p> : null}
                {group.rooms.map((room) => (
                  <button
                    key={room.id}
                    type="button"
                    onClick={() => onOpenRoom(room.id)}
                    className="flex items-center gap-3 rounded-2xl border border-line bg-surface p-3 text-left"
                  >
                    <StatusCircle label={room.room_number} tone={roomStatusTone(room.status)} />
                    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
                      <StatusPill label={t(`status.${room.status}` as const)} tone={roomStatusTone(room.status)} />
                      {room.priority === 'alta' ? <StatusPill label={t('priority.alta')} tone="bad" /> : null}
                      {stayBadges.has(room.room_number) ? <StayBadge value={stayBadges.get(room.room_number)!} /> : null}
                    </div>
                    <ChevronRight size={18} className="shrink-0 text-muted" />
                  </button>
                ))}
              </div>
            ))}
          </div>
        </>
      ) : null}

      {showRooms && lowStockItems.length > 0 ? (
        <>
          <p className="mb-2 mt-6 px-5 text-xs font-bold tracking-wide text-muted">{t('home.lowStockTitle')}</p>
          <div className="flex flex-col gap-2 px-5">
            {lowStockItems.map((item) => (
              <div key={item.id} className="flex items-center gap-3 rounded-2xl border border-line bg-surface p-3">
                <Package size={18} className="shrink-0 text-muted" />
                <p className="min-w-0 flex-1 truncate text-sm font-semibold text-foreground">{item.name}</p>
                {restockSentIds.has(item.id) ? (
                  <p className="shrink-0 text-xs font-semibold text-accent">{t('home.restockSent')}</p>
                ) : (
                  <Button variant="secondary" size="sm" onClick={() => void onSendRestock(item)}>
                    {t('home.restockButton')}
                  </Button>
                )}
              </div>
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
