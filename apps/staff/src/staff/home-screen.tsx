import { useEffect, useState } from 'react'
import { Bell, Check, ChevronRight, LifeBuoy, MessageSquare, Package, Wrench } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/lib/auth-context'
import { useLocale } from '@/lib/i18n/locale-context'
import {
  listLowStockItems,
  listOpenMaintenanceTickets,
  listRoomZones,
  listTodayRoomTasks,
  listTodayStayBadges,
  sendRestockRequest,
  subscribeToHelpRequests,
  subscribeToHousekeepingMessages,
  subscribeToInventoryItems,
  subscribeToMaintenanceTickets,
  subscribeToRestockRequests,
  subscribeToRoomTasks,
  type HelpRequestPayload,
  type HousekeepingMessage,
  type LowStockItem,
  type RestockRequestPayload,
  type StayBadgeInfo,
} from '@/lib/staff-api'
import { playAlertSound } from '@/lib/beep'
import { roomStatusIcon, roomStatusTone, ticketStatusIcon, ticketStatusTone } from '@/lib/status-colors'
import { StatusCircle, StatusPill } from '@/components/status-pill'
import { DndBadge, StayBadge } from '@/components/stay-badge'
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
  label: string
  isZone: boolean
  rooms: RoomTask[]
}

function groupRoomsByFloor(rooms: RoomTask[]): RoomGroup[] {
  const groups: RoomGroup[] = []
  for (const room of rooms) {
    const floor = floorKeyFor(room.room_number)
    const current = groups[groups.length - 1]
    if (current && !current.isZone && current.label === floor) current.rooms.push(room)
    else groups.push({ label: floor, isZone: false, rooms: [room] })
  }
  return groups
}

// housekeeping-ops UX proposal, phase 4: used instead of groupRoomsByFloor
// only once a property has set at least one room's zone (see
// listRoomZones) -- a zone label has no relation to room_number order (a
// "VIP" zone can span several floors), so this buckets by key across the
// whole list rather than merging contiguous runs. Rooms with no zone set
// land in one trailing "no zone" bucket instead of being scattered among
// the real zones, so a property can adopt zones room by room.
function RoomCard({
  room, onOpen, stayBadge, t,
}: {
  room: RoomTask
  onOpen: () => void
  stayBadge: StayBadgeInfo | undefined
  t: ReturnType<typeof useLocale>['t']
}) {
  return (
    <button type="button" onClick={onOpen} className="flex items-center gap-3 rounded-2xl border border-line bg-surface p-3 text-left">
      <StatusCircle label={room.room_number} tone={roomStatusTone(room.status)} />
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
        <StatusPill label={t(`status.${room.status}` as const)} tone={roomStatusTone(room.status)} icon={roomStatusIcon(room.status)} />
        {room.priority === 'alta' ? <StatusPill label={t('priority.alta')} tone="bad" /> : null}
        {stayBadge ? <StayBadge info={stayBadge} /> : null}
        {room.do_not_disturb ? <DndBadge /> : null}
      </div>
      <ChevronRight size={18} className="shrink-0 text-muted" />
    </button>
  )
}

function groupRoomsByZone(rooms: RoomTask[], zones: Map<string, string>): RoomGroup[] {
  const buckets = new Map<string, RoomTask[]>()
  const order: string[] = []
  const unassigned: RoomTask[] = []
  for (const room of rooms) {
    const zone = zones.get(room.room_number)
    if (!zone) { unassigned.push(room); continue }
    if (!buckets.has(zone)) { buckets.set(zone, []); order.push(zone) }
    buckets.get(zone)!.push(room)
  }
  const groups = order.map((zone) => ({ label: zone, isZone: true, rooms: buckets.get(zone)! }))
  if (unassigned.length > 0) groups.push({ label: '', isZone: true, rooms: unassigned })
  return groups
}

export function HomeScreen({ onOpenRoom, onOpenTicket }: { onOpenRoom: (id: string) => void; onOpenTicket: (id: string) => void }) {
  const { staff } = useAuth()
  const { t } = useLocale()
  const [rooms, setRooms] = useState<RoomTask[]>([])
  const [tickets, setTickets] = useState<MaintenanceTicket[]>([])
  const [stayBadges, setStayBadges] = useState<Map<string, StayBadgeInfo>>(new Map())
  const [error, setError] = useState<string | null>(null)
  const [helpAlert, setHelpAlert] = useState<HelpRequestPayload | null>(null)
  const [lowStockItems, setLowStockItems] = useState<LowStockItem[]>([])
  const [restockAlert, setRestockAlert] = useState<RestockRequestPayload | null>(null)
  const [restockSentIds, setRestockSentIds] = useState<Set<string>>(new Set())
  const [roomZones, setRoomZones] = useState<Map<string, string>>(new Map())
  const [roomReadyAlert, setRoomReadyAlert] = useState<HousekeepingMessage | null>(null)
  const [deptMessageAlert, setDeptMessageAlert] = useState<HousekeepingMessage | null>(null)

  // A person can now belong to more than one reparto (e.g. a facchino
  // flagged into both Housekeeping and Manutenzione) -- check membership,
  // not a single equality, so every reparto they belong to shows its
  // section. `departments` always includes `department`'s own value.
  const showRooms = (staff?.profile.departments.includes('housekeeping') ?? false) || staff?.profile.role === 'admin'
  const showTickets = (staff?.profile.departments.includes('maintenance') ?? false) || staff?.profile.role === 'admin'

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

  // housekeeping-ops UX proposal, phase 4: fetched once, not subscribed --
  // a zone label is set rarely (by the manager, not during a shift), same
  // one-shot best-effort posture as the stay badges above.
  useEffect(() => {
    if (!staff || !showRooms) return
    let active = true
    listRoomZones(supabase, staff.profile.hotel_id)
      .then((zones) => { if (active) setRoomZones(zones) })
      .catch(() => {})
    return () => { active = false }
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

  // housekeeping-ops UX proposal, phase 5 REVISED: one subscription on the
  // shared cross-app housekeeping_messages table (see staff-api.ts) covers
  // both "Camera pronta" (phrase_code 'room_ready') and "frasi pronte"/free
  // messages -- relevance is filtered here, client-side, same posture as
  // before: an admin sees everything, everyone else only what's addressed
  // to their own department or to "Tutti" (target_department null). A
  // message this device itself just sent arrives back through the same
  // postgres_changes stream (unlike Broadcast, there is no "exclude
  // sender" option), so it's dropped by sender_profile_id instead.
  useEffect(() => {
    if (!staff) return
    const unsubscribe = subscribeToHousekeepingMessages(supabase, staff.property.id, (message) => {
      if (message.sender_profile_id === staff.profile.authUserId) return
      const relevant = staff.profile.role === 'admin' || message.target_department === null || (message.target_department != null && staff.profile.departments.includes(message.target_department))
      if (!relevant) return
      playAlertSound()
      if (message.phrase_code === 'room_ready') setRoomReadyAlert(message)
      else setDeptMessageAlert(message)
    })
    return unsubscribe
  }, [staff])

  useEffect(() => {
    if (!roomReadyAlert) return
    const timer = window.setTimeout(() => setRoomReadyAlert(null), 15000)
    return () => window.clearTimeout(timer)
  }, [roomReadyAlert])

  useEffect(() => {
    if (!deptMessageAlert) return
    const timer = window.setTimeout(() => setDeptMessageAlert(null), 15000)
    return () => window.clearTimeout(timer)
  }, [deptMessageAlert])

  if (!staff) return null
  const pendingCount = rooms.filter((r) => r.status !== 'inspected').length
  // Rooms a manager assigned specifically to this cameriera/facchino --
  // surfaced as their own section up top (feedback: "non è chiaro se mi
  // viene assegnata una camera"), excluded from the floor/zone groups below
  // so a room never appears twice on the same screen.
  const myRooms = rooms.filter((r) => r.assigned_staff_id === staff.profile.id)
  const otherRooms = rooms.filter((r) => r.assigned_staff_id !== staff.profile.id)
  const roomGroups = roomZones.size > 0 ? groupRoomsByZone(otherRooms, roomZones) : groupRoomsByFloor(otherRooms)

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

      {roomReadyAlert ? (
        <button
          type="button"
          onClick={() => setRoomReadyAlert(null)}
          className="mx-5 mt-4 flex items-center gap-3 rounded-2xl bg-accent-soft px-5 py-4 text-left"
        >
          <Check size={20} className="shrink-0 text-accent" />
          <p className="text-sm font-semibold leading-tight text-accent">
            {t('home.roomReadyAlert', { room: roomReadyAlert.room_number ?? '' })}
          </p>
        </button>
      ) : null}

      {deptMessageAlert ? (
        <button
          type="button"
          onClick={() => setDeptMessageAlert(null)}
          className="mx-5 mt-4 flex items-center gap-3 rounded-2xl bg-accent-soft px-5 py-4 text-left"
        >
          <MessageSquare size={20} className="shrink-0 text-accent" />
          <p className="text-sm font-semibold leading-tight text-accent">
            {deptMessageAlert.phrase_code === 'running_late'
              ? t('home.deptMessageRunningLateAlert', { room: deptMessageAlert.room_number ?? '', name: deptMessageAlert.sender_name })
              : deptMessageAlert.phrase_code === 'guest_needs_assistance'
                ? t('home.deptMessageGuestAssistanceAlert', { room: deptMessageAlert.room_number ?? '', name: deptMessageAlert.sender_name })
                : `${deptMessageAlert.sender_name}: ${deptMessageAlert.body}`}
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

          {myRooms.length > 0 ? (
            <>
              <p className="mb-2 mt-5 px-5 text-xs font-bold tracking-wide text-accent">{t('home.assignedToMe', { count: myRooms.length })}</p>
              <div className="flex flex-col gap-2 px-5">
                {myRooms.map((room) => (
                  <RoomCard key={room.id} room={room} onOpen={() => onOpenRoom(room.id)} stayBadge={stayBadges.get(room.room_number)} t={t} />
                ))}
              </div>
            </>
          ) : null}

          <p className="mb-2 mt-5 px-5 text-xs font-bold tracking-wide text-muted">{t('home.roomsToday')}</p>
          <div className="flex flex-col gap-4 px-5">
            {rooms.length === 0 ? <p className="text-sm text-muted">{t('home.noRooms')}</p> : null}
            {otherRooms.length === 0 && myRooms.length > 0 ? <p className="text-sm text-muted">{t('home.allOtherRoomsAssigned')}</p> : null}
            {roomGroups.map((group) => (
              <div key={`${group.isZone ? 'zone' : 'floor'}-${group.label}`} className="flex flex-col gap-2">
                {roomGroups.length > 1 ? (
                  <p className="text-xs font-bold tracking-wide text-muted">
                    {group.isZone ? (group.label ? t('home.zoneLabel', { zone: group.label }) : t('home.noZoneLabel')) : t('home.floorLabel', { floor: group.label })}
                  </p>
                ) : null}
                {group.rooms.map((room) => (
                  <RoomCard key={room.id} room={room} onOpen={() => onOpenRoom(room.id)} stayBadge={stayBadges.get(room.room_number)} t={t} />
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
                <StatusPill label={t(`status.${ticket.status}` as const)} tone={ticketStatusTone(ticket.status)} icon={ticketStatusIcon(ticket.status)} />
              </button>
            ))}
          </div>
        </>
      ) : null}

      <div className="pb-6" />
    </div>
  )
}
