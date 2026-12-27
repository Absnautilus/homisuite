import { Fragment, useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { Button, Checkbox, Modal } from '@homisuite/ui'
import { BellOff, Building2, Columns3, DoorOpen, Moon, Pencil, Plus, RotateCcw, Search, Table, Trash2 } from 'lucide-react'
import { FullscreenableCard } from '../../components/FullscreenableCard'
import { Select } from '../../components/Select'
import { useConfirm } from '../../components/ConfirmDialog'
import { supabase } from '../../core/client'
import { AttachmentsSection } from './AttachmentsSection'
import {
  completeRoomTask,
  createRoomTask,
  deleteRoomTask,
  getCoreHotelIdForProperty,
  inspectRoomTask,
  listChecklistItems,
  listChecklistTemplates,
  listCoreActiveRooms,
  listRoomChecklistOverrides,
  listRoomTasks,
  listStaffRoster,
  listTodayCheckouts,
  listTodayStayovers,
  nightsSinceCheckIn,
  revertRoomTaskStatus,
  setRoomTaskStatus,
  startRoomTask,
  subscribeToRoomTasks,
  toggleRoomTaskChecklistItem,
  updateRoomTask,
  updateRoomTaskAssignee,
  updateRoomTaskDoNotDisturb,
  updateRoomTaskPriority,
  type CoreCheckout,
  type CoreRoomOption,
  type CoreStayover,
} from './api'
import {
  recurrenceLabel,
  ROOM_TASK_PRIORITY_LABELS,
  ROOM_TASK_PRIORITY_RANK,
  ROOM_TASK_STATUS_LABELS,
  ROOM_TASK_STAY_TYPE_LABELS,
  type ChecklistItem,
  type ChecklistTemplate,
  type RoomChecklistOverride,
  type RoomTask,
  type RoomTaskPriority,
  type RoomTaskStatus,
  type RoomTaskStayType,
  type StaffRosterRow,
} from './types'
import { ROOM_TASK_STATUS_ICON } from './statusIcons'

// 'cleaned'/'inspected' get their own status-room-* classes -- the plain
// status-cleaned/status-inspected are shared generic green/grey elsewhere
// in this module (stock OK, supplier active, ticket risolto) and keep
// those colors; only the room task pill reads sky-blue/green here.
function roomStatusPillClass(status: RoomTask['status']): string {
  if (status === 'cleaned') return 'room-cleaned'
  if (status === 'inspected') return 'room-inspected'
  return status
}

function RoomStatusPill({ status }: { status: RoomTask['status'] }) {
  const Icon = ROOM_TASK_STATUS_ICON[status]
  return (
    <span className={`hk-pill has-icon status-${roomStatusPillClass(status)}`}>
      <Icon size={12} /> {ROOM_TASK_STATUS_LABELS[status]}
    </span>
  )
}

function StayTag({ task }: { task: RoomTask }) {
  if (task.stay_type === 'departure') {
    return <span className="hk-stay-tag"><DoorOpen size={10} /> {ROOM_TASK_STAY_TYPE_LABELS.departure}</span>
  }
  return <span className="hk-stay-tag stayover"><Moon size={10} /> {ROOM_TASK_STAY_TYPE_LABELS.stayover} · notte {task.stay_night}</span>
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10)
}

// Local-day bounds, not UTC-day -- a checkout at 10:00 local shouldn't fall
// outside "today" just because UTC has already rolled to tomorrow (or not
// yet rolled from yesterday) for this timezone.
function todayBoundsIso(): { start: string; end: string } {
  const now = new Date()
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const end = new Date(start)
  end.setDate(end.getDate() + 1)
  return { start: start.toISOString(), end: end.toISOString() }
}

function minutesBetween(startIso: string, endIso: string): number {
  return Math.max(0, Math.round((new Date(endIso).getTime() - new Date(startIso).getTime()) / 60000))
}

function effectiveTemplateId(task: RoomTask, overridesByRoom: Map<string, RoomChecklistOverride>, defaultTemplateId: string | null): string | null {
  return task.checklist_template_id ?? overridesByRoom.get(task.room_number)?.template_id ?? defaultTemplateId
}

// Which checklist items are due TODAY for this task -- always every item
// on a departure (full clean); on a stayover, only the items whose
// recurrence_every_days divides the current stay_night evenly.
function dueChecklistItems(task: RoomTask, templateItems: ChecklistItem[]): Array<ChecklistItem & { due: boolean }> {
  return templateItems.map((item) => ({
    ...item,
    due: task.stay_type === 'departure' || (task.stay_night != null && task.stay_night % item.recurrence_every_days === 0),
  }))
}

// Same floor-key heuristic apps/staff's home-screen.tsx uses (phase 1 of
// the housekeeping-ops UX proposal): everything but a room number's last
// two digits ("101" -> "1", "1203" -> "12"). Piano/zona groups by
// rooms.zone instead once a property has set at least one (phase 4), same
// "zones first, floor as the no-zone fallback" rule apps/staff applies.
function floorKeyFor(roomNumber: string): string {
  const trimmed = roomNumber.trim()
  return trimmed.length > 2 ? trimmed.slice(0, -2) : trimmed.slice(0, 1)
}

type ViewMode = 'tabella' | 'kanban' | 'piano'
type TipoFilter = 'tutte' | RoomTaskStayType
const STATUS_ORDER: RoomTaskStatus[] = ['to_clean', 'in_progress', 'cleaned', 'inspected']

interface PuliziaCameraOggiTabProps {
  propertyId: string
  canManage: boolean
}

export function PuliziaCameraOggiTab({ propertyId, canManage }: PuliziaCameraOggiTabProps) {
  const [tasks, setTasks] = useState<RoomTask[]>([])
  const [templates, setTemplates] = useState<ChecklistTemplate[]>([])
  const [items, setItems] = useState<ChecklistItem[]>([])
  const [overrides, setOverrides] = useState<RoomChecklistOverride[]>([])
  const [roster, setRoster] = useState<StaffRosterRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [rowError, setRowError] = useState<string | null>(null)
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const [taskModal, setTaskModal] = useState<RoomTask | 'new' | null>(null)
  const [savingId, setSavingId] = useState<string | null>(null)
  const [confirmDialog, confirm] = useConfirm()
  const [coreRooms, setCoreRooms] = useState<CoreRoomOption[]>([])
  const [todayCheckouts, setTodayCheckouts] = useState<CoreCheckout[]>([])
  const [todayStayovers, setTodayStayovers] = useState<CoreStayover[]>([])
  const [generatingCheckouts, setGeneratingCheckouts] = useState(false)
  const [generatingStayovers, setGeneratingStayovers] = useState(false)
  const taskDate = todayIso()

  const [view, setView] = useState<ViewMode>('tabella')
  const [search, setSearch] = useState('')
  const [tipoFilter, setTipoFilter] = useState<TipoFilter>('tutte')
  const [statusFilter, setStatusFilter] = useState<Set<RoomTaskStatus>>(new Set(STATUS_ORDER))
  const [dndOpen, setDndOpen] = useState(false)
  const [draggingId, setDraggingId] = useState<string | null>(null)
  const [dropHoverStatus, setDropHoverStatus] = useState<RoomTaskStatus | null>(null)

  const load = useCallback(async () => {
    try {
      setError(null)
      const [nextTasks, nextTemplates, nextOverrides, nextRoster] = await Promise.all([
        listRoomTasks(supabase, propertyId, taskDate),
        listChecklistTemplates(supabase, propertyId),
        listRoomChecklistOverrides(supabase, propertyId),
        listStaffRoster(supabase, propertyId),
      ])
      setTasks(nextTasks)
      setTemplates(nextTemplates)
      setOverrides(nextOverrides)
      setRoster(nextRoster)
      setItems(await listChecklistItems(supabase, propertyId))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Impossibile caricare le camere di oggi.')
    } finally {
      setLoading(false)
    }
  }, [propertyId, taskDate])

  // Best-effort: a property with no Core rooms/stays mapping (or a manager
  // without core.rooms.read/core.stays.read) simply never gets this
  // shortcut -- the manual "Aggiungi camera" flow underneath still works
  // exactly as before.
  useEffect(() => {
    let cancelled = false
    void getCoreHotelIdForProperty(supabase, propertyId)
      .then(async (hotelId) => {
        if (cancelled || !hotelId) return
        const { start, end } = todayBoundsIso()
        const [rooms, checkouts, stayovers] = await Promise.all([
          listCoreActiveRooms(supabase, hotelId),
          listTodayCheckouts(supabase, hotelId, start, end),
          listTodayStayovers(supabase, hotelId, end),
        ])
        if (cancelled) return
        setCoreRooms(rooms)
        setTodayCheckouts(checkouts)
        setTodayStayovers(stayovers)
      })
      .catch(() => { /* no Core rooms access here -- manual entry stays available */ })
    return () => { cancelled = true }
  }, [propertyId])

  useEffect(() => { void load() }, [load])
  useEffect(() => subscribeToRoomTasks(supabase, propertyId, () => void load()), [propertyId, load])

  const defaultTemplate = templates.find((t) => t.is_default) ?? null
  const overridesByRoom = useMemo(() => new Map(overrides.map((o) => [o.room_number, o])), [overrides])
  const zoneByRoom = useMemo(() => new Map(coreRooms.filter((r) => r.zone).map((r) => [r.room_number, r.zone as string])), [coreRooms])
  const hasAnyZone = zoneByRoom.size > 0
  const itemsByTemplate = useMemo(() => {
    const map = new Map<string, ChecklistItem[]>()
    for (const item of items) {
      const list = map.get(item.template_id) ?? []
      list.push(item)
      map.set(item.template_id, list)
    }
    return map
  }, [items])

  const sortedTasks = useMemo(
    () => [...tasks].sort((a, b) => {
      if (a.do_not_disturb !== b.do_not_disturb) return a.do_not_disturb ? 1 : -1
      const rankDiff = ROOM_TASK_PRIORITY_RANK[a.priority] - ROOM_TASK_PRIORITY_RANK[b.priority]
      if (rankDiff !== 0) return rankDiff
      return a.room_number.localeCompare(b.room_number, 'it', { numeric: true })
    }),
    [tasks],
  )

  const matchesFilters = useCallback((task: RoomTask) => {
    const q = search.trim().toLowerCase()
    if (q) {
      const staffName = roster.find((s) => s.id === task.assigned_staff_id)?.name ?? ''
      if (!task.room_number.toLowerCase().includes(q) && !staffName.toLowerCase().includes(q)) return false
    }
    if (tipoFilter !== 'tutte' && task.stay_type !== tipoFilter) return false
    if (!statusFilter.has(task.status)) return false
    return true
  }, [search, tipoFilter, statusFilter, roster])

  const visibleTasks = useMemo(() => sortedTasks.filter((t) => !t.do_not_disturb && matchesFilters(t)), [sortedTasks, matchesFilters])
  const visibleDndTasks = useMemo(() => sortedTasks.filter((t) => t.do_not_disturb && matchesFilters(t)), [sortedTasks, matchesFilters])

  const stats = useMemo(() => {
    const active = tasks.filter((t) => !t.do_not_disturb)
    return {
      to_clean: active.filter((t) => t.status === 'to_clean').length,
      in_progress: active.filter((t) => t.status === 'in_progress').length,
      cleaned: active.filter((t) => t.status === 'cleaned').length,
      inspected: active.filter((t) => t.status === 'inspected').length,
      dnd: tasks.filter((t) => t.do_not_disturb).length,
    }
  }, [tasks])

  async function withRowError(id: string, action: () => Promise<void>) {
    setRowError(null)
    setSavingId(id)
    try {
      await action()
    } catch (cause) {
      setRowError(cause instanceof Error ? cause.message : 'Operazione non riuscita.')
      await load()
    } finally {
      setSavingId(null)
    }
  }

  const pendingCheckouts = useMemo(
    () => todayCheckouts.filter((c) => !tasks.some((t) => t.room_number === c.room_number)),
    [todayCheckouts, tasks],
  )
  const pendingStayovers = useMemo(
    () => todayStayovers.filter((s) => !tasks.some((t) => t.room_number === s.room_number)),
    [todayStayovers, tasks],
  )

  async function generateFromCheckouts() {
    setGeneratingCheckouts(true)
    setError(null)
    try {
      for (const checkout of pendingCheckouts) {
        await createRoomTask(supabase, propertyId, {
          room_number: checkout.room_number,
          task_date: taskDate,
          priority: 'media',
          stay_type: 'departure',
          stay_night: null,
          do_not_disturb: false,
          clean_window_start: null,
          clean_window_end: null,
          checklist_template_id: null,
          note: `Check-out ${new Date(checkout.check_out_at).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })} — ${checkout.guest_last_name}`,
        })
      }
      await load()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Impossibile generare le camere dai check-out di oggi.')
    } finally {
      setGeneratingCheckouts(false)
    }
  }

  async function generateFromStayovers() {
    setGeneratingStayovers(true)
    setError(null)
    try {
      for (const stayover of pendingStayovers) {
        const night = nightsSinceCheckIn(stayover.check_in_at, taskDate)
        await createRoomTask(supabase, propertyId, {
          room_number: stayover.room_number,
          task_date: taskDate,
          priority: 'media',
          stay_type: 'stayover',
          stay_night: night,
          do_not_disturb: false,
          clean_window_start: null,
          clean_window_end: null,
          checklist_template_id: null,
          note: `Fermata, notte ${night} — ${stayover.guest_last_name}`,
        })
      }
      await load()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Impossibile generare le camere dalle fermate di oggi.')
    } finally {
      setGeneratingStayovers(false)
    }
  }

  async function onDeleteTask(task: RoomTask) {
    const confirmed = await confirm({
      title: 'Rimuovere la camera?',
      description: `La camera ${task.room_number} verrà rimossa dal giro di oggi.`,
      confirmLabel: 'Rimuovi',
    })
    if (!confirmed) return
    await withRowError(task.id, () => deleteRoomTask(supabase, task.id))
  }

  function toggleStatusFilter(status: RoomTaskStatus) {
    setStatusFilter((prev) => {
      const next = new Set(prev)
      if (next.has(status)) next.delete(status); else next.add(status)
      return next
    })
  }

  function renderActionButton(task: RoomTask, disabled: boolean) {
    if (task.status === 'to_clean') return <Button variant="secondary" disabled={disabled} onClick={() => void withRowError(task.id, () => startRoomTask(supabase, task.id))}>Inizia pulizia</Button>
    if (task.status === 'in_progress') return <Button variant="secondary" disabled={disabled} onClick={() => void withRowError(task.id, () => completeRoomTask(supabase, task.id))}>Completa</Button>
    if (task.status === 'cleaned') return <Button variant="secondary" disabled={disabled} onClick={() => void withRowError(task.id, () => inspectRoomTask(supabase, task.id, null))}>Ispeziona</Button>
    return <span style={{ color: 'var(--muted)', fontSize: 12 }}>✓ OK</span>
  }

  function renderManageButtons(task: RoomTask, disabled: boolean) {
    if (!canManage) return null
    return (
      <>
        <button
          type="button"
          className={`hk-dnd-toggle${task.do_not_disturb ? ' is-active' : ''}`}
          title={task.do_not_disturb ? 'Riattiva pulizia (rimuovi Non disturbare)' : 'Segna Non disturbare'}
          aria-label={task.do_not_disturb ? `Rimuovi Non disturbare per la camera ${task.room_number}` : `Segna Non disturbare per la camera ${task.room_number}`}
          disabled={disabled}
          onClick={() => void withRowError(task.id, () => updateRoomTaskDoNotDisturb(supabase, task.id, !task.do_not_disturb))}
        ><BellOff size={15} /></button>
        {!task.do_not_disturb && task.status !== 'to_clean' ? (
          <button
            type="button"
            className="dining-activity-btn"
            title="Annulla stato"
            aria-label="Annulla stato"
            disabled={disabled}
            onClick={() => void withRowError(task.id, () => revertRoomTaskStatus(supabase, task))}
          ><RotateCcw size={15} /></button>
        ) : null}
        <button type="button" className="dining-activity-btn" title="Modifica camera" aria-label={`Modifica camera ${task.room_number}`} onClick={() => setTaskModal(task)}><Pencil size={15} /></button>
        <button type="button" className="dining-activity-btn" title="Rimuovi camera" aria-label={`Rimuovi camera ${task.room_number}`} onClick={() => void onDeleteTask(task)}><Trash2 size={15} /></button>
      </>
    )
  }

  function renderChecklistContent(task: RoomTask, templateItems: ChecklistItem[]) {
    const dueItems = dueChecklistItems(task, templateItems)
    return (
      <>
        {task.note ? <p style={{ fontSize: 12.5, color: 'var(--muted)', marginBottom: 10 }}>{task.note}</p> : null}
        {task.stay_type === 'stayover' ? (
          <p style={{ fontSize: 11.5, color: 'var(--muted)', margin: '0 0 8px' }}>
            Fermata, notte {task.stay_night} — solo le voci dovute oggi sono attive.
          </p>
        ) : null}
        <div className="hk-checklist-items">
          {dueItems.map((item) => {
            const checked = task.checked_item_ids.includes(item.id)
            const inputId = `hk-item-${task.id}-${item.id}`
            return (
              <label key={item.id} htmlFor={inputId} className={[checked ? 'done' : '', item.due ? 'due-on' : 'due-off'].join(' ').trim()}>
                <Checkbox
                  id={inputId}
                  checked={checked}
                  disabled={savingId === task.id || !item.due}
                  onCheckedChange={(next) => void withRowError(task.id, () => toggleRoomTaskChecklistItem(supabase, task, item.id, next))}
                />
                <span>{item.label}</span>
                {task.stay_type === 'stayover' ? (
                  <span className="hk-checklist-freq">{recurrenceLabel(item.recurrence_every_days)} · {item.due ? 'oggi' : 'non oggi'}</span>
                ) : null}
              </label>
            )
          })}
        </div>
      </>
    )
  }

  function renderChecklistRow(task: RoomTask) {
    const templateId = effectiveTemplateId(task, overridesByRoom, defaultTemplate?.id ?? null)
    const templateItems = templateId ? (itemsByTemplate.get(templateId) ?? []) : []
    if (templateItems.length === 0) return null
    return (
      <tr className="hk-checklist-row">
        <td colSpan={8}>{renderChecklistContent(task, templateItems)}</td>
      </tr>
    )
  }

  function renderRoomCard(task: RoomTask, isDnd: boolean) {
    const templateId = effectiveTemplateId(task, overridesByRoom, defaultTemplate?.id ?? null)
    const templateItems = templateId ? (itemsByTemplate.get(templateId) ?? []) : []
    const dueItems = dueChecklistItems(task, templateItems).filter((i) => i.due)
    const checkedDue = dueItems.filter((i) => task.checked_item_ids.includes(i.id)).length
    const expanded = expandedId === task.id
    const disabled = savingId === task.id
    const elapsedMinutes = task.status === 'in_progress' && task.started_at ? minutesBetween(task.started_at, new Date().toISOString()) : null
    const doneAt = task.status === 'inspected' ? task.inspected_at : task.status === 'cleaned' ? task.completed_at : null
    const durationMinutes = doneAt && task.started_at ? minutesBetween(task.started_at, doneAt) : null
    return (
      <div key={task.id} className={`hk-card hk-stripe-${task.priority}`}>
        <button
          type="button"
          className="hk-card-top"
          onClick={() => setExpandedId(expanded ? null : task.id)}
        >
          <div className="hk-card-id">
            <span>{task.room_number}</span>
            <StayTag task={task} />
          </div>
          <div className="hk-card-pills">
            {isDnd ? <span className="hk-pill status-inspected">🚫 Non disturbare</span> : <RoomStatusPill status={task.status} />}
            <span className={`hk-pill priority-${task.priority}`}>{ROOM_TASK_PRIORITY_LABELS[task.priority]}</span>
            <span className="hk-card-chevron">{expanded ? '▾' : '▸'}</span>
          </div>
        </button>
        {expanded ? (
          <>
            <div className="hk-card-sub">
              <span>{roster.find((s) => s.id === task.assigned_staff_id)?.name ?? '—'}</span>
              <span>{templateItems.length > 0 ? `${checkedDue}/${dueItems.length}` : '—'}</span>
              <span>
                {elapsedMinutes != null ? `⏱ ${elapsedMinutes} min` : durationMinutes != null ? `✓ ${durationMinutes} min` : '—'}
              </span>
            </div>
            {templateItems.length > 0 ? (
              <div className="hk-card-checklist">{renderChecklistContent(task, templateItems)}</div>
            ) : null}
            {!isDnd ? <div className="hk-card-actions">{renderActionButton(task, disabled)}</div> : null}
            {canManage ? <div className="hk-card-manage">{renderManageButtons(task, disabled)}</div> : null}
          </>
        ) : null}
      </div>
    )
  }

  function renderCards() {
    return (
      <div className="hk-cards-mobile">
        {visibleTasks.map((task) => renderRoomCard(task, false))}
        {visibleTasks.length === 0 ? <p style={{ textAlign: 'center', color: 'var(--muted)', fontSize: 13, padding: '8px 0' }}>Nessuna camera corrisponde ai filtri.</p> : null}
        {visibleDndTasks.length > 0 ? (
          <>
            <button type="button" className={`hk-dnd-toggle-row${dndOpen ? ' is-open' : ''}`} style={{ borderRadius: 'var(--r-md)', textAlign: 'left', width: '100%' }} onClick={() => setDndOpen((v) => !v)}>
              ▸ Non disturbare ({visibleDndTasks.length})
            </button>
            {dndOpen ? visibleDndTasks.map((task) => renderRoomCard(task, true)) : null}
          </>
        ) : null}
      </div>
    )
  }

  function renderTable() {
    return (
      <>
      {renderCards()}
      <div className="hk-table-desktop">
      <div className="dining-grid-wrap">
        <table className="dining-dense">
          <thead>
            <tr>
              <th></th>
              <th>Camera</th>
              <th>Priorità</th>
              <th>Stato</th>
              <th>Cameriera ai piani</th>
              <th>Checklist</th>
              <th>Tempo</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {visibleTasks.map((task) => {
              const templateId = effectiveTemplateId(task, overridesByRoom, defaultTemplate?.id ?? null)
              const templateItems = templateId ? (itemsByTemplate.get(templateId) ?? []) : []
              const dueItems = dueChecklistItems(task, templateItems).filter((i) => i.due)
              const checkedDue = dueItems.filter((i) => task.checked_item_ids.includes(i.id)).length
              const expanded = expandedId === task.id
              const disabled = savingId === task.id
              const elapsedMinutes = task.status === 'in_progress' && task.started_at ? minutesBetween(task.started_at, new Date().toISOString()) : null
              const doneAt = task.status === 'inspected' ? task.inspected_at : task.status === 'cleaned' ? task.completed_at : null
              const durationMinutes = doneAt && task.started_at ? minutesBetween(task.started_at, doneAt) : null
              return (
                <Fragment key={task.id}>
                  <tr className={`hk-stripe-${task.priority}`} onClick={() => setExpandedId(expanded ? null : task.id)}>
                    <td>
                      {templateItems.length > 0 ? (
                        <button type="button" className="hk-expand-toggle" onClick={(e) => { e.stopPropagation(); setExpandedId(expanded ? null : task.id) }}>
                          {expanded ? '▾' : '▸'}
                        </button>
                      ) : null}
                    </td>
                    <td>
                      <div className="hk-room-id-col">
                        <span>{task.room_number}</span>
                        <StayTag task={task} />
                      </div>
                    </td>
                    <td onClick={(e) => e.stopPropagation()}>
                      {canManage ? (
                        <Select
                          id={`hk-priority-${task.id}`}
                          name="priority"
                          value={task.priority}
                          disabled={disabled}
                          triggerClassName={`dining-pill-select hk-pill priority-${task.priority}`}
                          onChange={(value) => void withRowError(task.id, () => updateRoomTaskPriority(supabase, task.id, value as RoomTaskPriority))}
                        >
                          {(Object.keys(ROOM_TASK_PRIORITY_LABELS) as RoomTaskPriority[]).map((p) => <option key={p} value={p}>{ROOM_TASK_PRIORITY_LABELS[p]}</option>)}
                        </Select>
                      ) : (
                        <span className={`hk-pill priority-${task.priority}`}>{ROOM_TASK_PRIORITY_LABELS[task.priority]}</span>
                      )}
                    </td>
                    <td>
                      <RoomStatusPill status={task.status} />
                      {task.clean_window_start && task.clean_window_end ? (
                        <div style={{ marginTop: 4 }}><span className="hk-pill status-to_clean">⏰ {task.clean_window_start.slice(0, 5)}–{task.clean_window_end.slice(0, 5)}</span></div>
                      ) : null}
                    </td>
                    <td onClick={(e) => e.stopPropagation()}>
                      {canManage ? (
                        <Select
                          id={`hk-assignee-${task.id}`}
                          name="assignee"
                          value={task.assigned_staff_id ?? ''}
                          disabled={disabled}
                          onChange={(value) => void withRowError(task.id, () => updateRoomTaskAssignee(supabase, task.id, value || null))}
                        >
                          <option value="">— Assegna —</option>
                          {roster.filter((s) => s.department === 'housekeeping').map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                        </Select>
                      ) : (
                        <span>{roster.find((s) => s.id === task.assigned_staff_id)?.name ?? '—'}</span>
                      )}
                    </td>
                    <td>{templateItems.length > 0 ? `${checkedDue}/${dueItems.length}` : '—'}</td>
                    <td>
                      {elapsedMinutes != null ? <span className="hk-time-badge is-live">⏱ {elapsedMinutes} min</span>
                        : durationMinutes != null ? <span className="hk-time-badge">✓ {durationMinutes} min</span>
                          : <span className="hk-time-badge">—</span>}
                    </td>
                    <td onClick={(e) => e.stopPropagation()}>
                      <div style={{ display: 'flex', gap: 4, alignItems: 'center', justifyContent: 'flex-end' }}>
                        {renderActionButton(task, disabled)}
                        {renderManageButtons(task, disabled)}
                      </div>
                    </td>
                  </tr>
                  {expanded ? renderChecklistRow(task) : null}
                </Fragment>
              )
            })}
            {visibleTasks.length === 0 ? (
              <tr><td colSpan={8} style={{ textAlign: 'center', color: 'var(--muted)', fontSize: 13, padding: 20 }}>Nessuna camera corrisponde ai filtri.</td></tr>
            ) : null}
            {visibleDndTasks.length > 0 ? (
              <>
                <tr className={`hk-dnd-toggle-row${dndOpen ? ' is-open' : ''}`} onClick={() => setDndOpen((v) => !v)}>
                  <td colSpan={8}>▸ Non disturbare ({visibleDndTasks.length})</td>
                </tr>
                {visibleDndTasks.map((task) => {
                  const disabled = savingId === task.id
                  return (
                    <tr key={task.id} className="hk-dnd-row" hidden={!dndOpen}>
                      <td></td>
                      <td>
                        <div className="hk-room-id-col">
                          <span>{task.room_number}</span>
                          <StayTag task={task} />
                        </div>
                      </td>
                      <td><span className={`hk-pill priority-${task.priority}`}>{ROOM_TASK_PRIORITY_LABELS[task.priority]}</span></td>
                      <td><span className="hk-pill status-inspected">🚫 Non disturbare</span></td>
                      <td>{roster.find((s) => s.id === task.assigned_staff_id)?.name ?? '—'}</td>
                      <td>—</td>
                      <td>—</td>
                      <td onClick={(e) => e.stopPropagation()}>
                        <div style={{ display: 'flex', gap: 4, alignItems: 'center', justifyContent: 'flex-end' }}>
                          {renderManageButtons(task, disabled)}
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </>
            ) : null}
          </tbody>
        </table>
      </div>
      </div>
      </>
    )
  }

  function renderKanban() {
    return (
      <div className="hk-kanban">
        {STATUS_ORDER.map((status) => {
          const rooms = visibleTasks.filter((t) => t.status === status)
          return (
            <div
              key={status}
              className={`hk-kcol${dropHoverStatus === status ? ' drop-hover' : ''}`}
              onDragOver={(e) => { e.preventDefault(); setDropHoverStatus(status) }}
              onDragLeave={() => setDropHoverStatus((s) => (s === status ? null : s))}
              onDrop={(e) => {
                e.preventDefault()
                setDropHoverStatus(null)
                const id = e.dataTransfer.getData('text/plain')
                const task = tasks.find((t) => t.id === id)
                if (task && task.status !== status) void withRowError(task.id, () => setRoomTaskStatus(supabase, task.id, status))
              }}
            >
              <div className="hk-kcol-head">
                <span className="label">{(() => { const Icon = ROOM_TASK_STATUS_ICON[status]; return <Icon size={13} /> })()} {ROOM_TASK_STATUS_LABELS[status]}</span>
                <span className="count">{rooms.length}</span>
              </div>
              {rooms.length === 0 ? <div className="hk-kcol-empty">Nessuna camera</div> : rooms.map((task) => (
                <div
                  key={task.id}
                  className={`hk-kcard hk-stripe-${task.priority}${draggingId === task.id ? ' is-dragging' : ''}`}
                  draggable
                  onDragStart={(e) => { setDraggingId(task.id); e.dataTransfer.setData('text/plain', task.id) }}
                  onDragEnd={() => setDraggingId(null)}
                >
                  <div className="room"><StayTag task={task} /></div>
                  <div className="meta">
                    <span style={{ fontWeight: 700 }}>{task.room_number}</span>
                    <span className="who">{roster.find((s) => s.id === task.assigned_staff_id)?.name ?? '—'}</span>
                  </div>
                </div>
              ))}
            </div>
          )
        })}
      </div>
    )
  }

  function renderFloors() {
    const buckets = new Map<string, RoomTask[]>()
    const order: string[] = []
    for (const task of visibleTasks) {
      const key = hasAnyZone ? (zoneByRoom.get(task.room_number) ?? '— Senza zona —') : `Piano ${floorKeyFor(task.room_number)}`
      if (!buckets.has(key)) { buckets.set(key, []); order.push(key) }
      buckets.get(key)!.push(task)
    }
    if (order.length === 0) return <p style={{ color: 'var(--muted)', fontSize: 13, padding: '0 20px 20px' }}>Nessuna camera corrisponde ai filtri.</p>
    return (
      <div className="hk-floors">
        {order.map((label, i) => {
          const rooms = buckets.get(label)!
          const done = rooms.filter((t) => t.status === 'cleaned' || t.status === 'inspected').length
          const allDone = rooms.length > 0 && done === rooms.length
          return (
            <div key={label}>
              <div className="hk-floor-head">
                <span className="n">{hasAnyZone ? i + 1 : label.replace('Piano ', '')}</span>
                <span className="label">{label}</span>
                <span className="bar"></span>
                <span className={`progress${allDone ? ' is-done' : ''}`}>{done}/{rooms.length} pronte</span>
              </div>
              <div className="hk-floor-rooms">
                {rooms.map((task) => (
                  <div key={task.id} className={`hk-rcard hk-stripe-${task.priority}`}>
                    <div className="top">
                      <span className="room">{(() => { const Icon = ROOM_TASK_STATUS_ICON[task.status]; return <Icon size={13} /> })()}{task.room_number}</span>
                      <span className={`hk-pill priority-${task.priority}`}>{ROOM_TASK_PRIORITY_LABELS[task.priority]}</span>
                    </div>
                    <StayTag task={task} />
                  </div>
                ))}
              </div>
            </div>
          )
        })}
      </div>
    )
  }

  return (
    <div className="page-stack">
      <div className="hk-stat-row">
        <div className="hk-stat tone-amber"><span className="n">{stats.to_clean}</span><span className="l">Da pulire</span></div>
        <div className="hk-stat tone-accent"><span className="n">{stats.in_progress}</span><span className="l">In corso</span></div>
        <div className="hk-stat tone-green"><span className="n">{stats.cleaned}</span><span className="l">Pulite</span></div>
        <div className="hk-stat"><span className="n">{stats.inspected}</span><span className="l">Ispezionate</span></div>
        <div className="hk-stat tone-slate"><span className="n">{stats.dnd}</span><span className="l">Non disturbare</span></div>
      </div>

      <FullscreenableCard label="Camere di oggi">
        <div className="dining-grid-toolbar">
          <h2 style={{ margin: 0, fontSize: 15, flex: 1 }}>Camere di oggi</h2>
          <div className="hk-view-switch" role="tablist" aria-label="Tipo di vista">
            <button type="button" className={view === 'tabella' ? 'active' : ''} onClick={() => setView('tabella')}><Table size={14} /> Tabella</button>
            <button type="button" className={view === 'kanban' ? 'active' : ''} onClick={() => setView('kanban')}><Columns3 size={14} /> Kanban</button>
            <button type="button" className={view === 'piano' ? 'active' : ''} onClick={() => setView('piano')}><Building2 size={14} /> Piano/zona</button>
          </div>
          {canManage && pendingCheckouts.length > 0 ? (
            <Button variant="secondary" disabled={generatingCheckouts} onClick={() => void generateFromCheckouts()}>
              {generatingCheckouts ? 'Generazione…' : `Genera da check-out di oggi (${pendingCheckouts.length})`}
            </Button>
          ) : null}
          {canManage && pendingStayovers.length > 0 ? (
            <Button variant="secondary" disabled={generatingStayovers} onClick={() => void generateFromStayovers()}>
              {generatingStayovers ? 'Generazione…' : `Genera da fermate di oggi (${pendingStayovers.length})`}
            </Button>
          ) : null}
          {canManage ? (
            <Button variant="primary" onClick={() => setTaskModal('new')}><Plus size={15} /> Aggiungi camera</Button>
          ) : null}
        </div>

        <div className="hk-filter-bar">
          <div className="dining-search-box">
            <Search size={14} />
            <input type="text" placeholder="Cerca camera o cameriera…" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <div className="hk-filter-sep"></div>
          <div className="hk-chip-group">
            <button type="button" className={`hk-chip${tipoFilter === 'tutte' ? ' active' : ''}`} onClick={() => setTipoFilter('tutte')}>Tutte</button>
            <button type="button" className={`hk-chip${tipoFilter === 'departure' ? ' active' : ''}`} onClick={() => setTipoFilter('departure')}>Partenze</button>
            <button type="button" className={`hk-chip${tipoFilter === 'stayover' ? ' active' : ''}`} onClick={() => setTipoFilter('stayover')}>Fermate</button>
          </div>
          <div className="hk-filter-sep"></div>
          <div className="hk-chip-group">
            {STATUS_ORDER.map((status) => (
              <button key={status} type="button" className={`hk-chip${statusFilter.has(status) ? ' active' : ''}`} onClick={() => toggleStatusFilter(status)}>
                {ROOM_TASK_STATUS_LABELS[status]}
              </button>
            ))}
          </div>
          <span className="hk-result-count">{visibleTasks.length + visibleDndTasks.length}/{tasks.length} camere</span>
        </div>

        {error ? <div className="shell-alert error" role="alert" style={{ margin: '0 20px 14px' }}>{error}</div> : null}
        {rowError ? <div className="shell-alert error" role="alert" style={{ margin: '0 20px 14px' }}>{rowError}</div> : null}
        {loading ? (
          <p style={{ padding: 20, color: 'var(--muted)', fontSize: 13 }}>Caricamento…</p>
        ) : tasks.length === 0 ? (
          <p style={{ padding: 20, color: 'var(--muted)', fontSize: 13 }}>Nessuna camera nel giro di oggi. Usa "Aggiungi camera" per iniziare.</p>
        ) : view === 'tabella' ? renderTable() : view === 'kanban' ? renderKanban() : renderFloors()}
      </FullscreenableCard>

      {taskModal ? (
        <RoomTaskModal
          propertyId={propertyId}
          taskDate={taskDate}
          templates={templates}
          coreRooms={coreRooms}
          task={taskModal === 'new' ? null : taskModal}
          onClose={() => setTaskModal(null)}
          onSaved={() => { setTaskModal(null); void load() }}
        />
      ) : null}
      {confirmDialog}
    </div>
  )
}

interface RoomTaskModalProps {
  propertyId: string
  taskDate: string
  templates: ChecklistTemplate[]
  coreRooms: CoreRoomOption[]
  task: RoomTask | null
  onClose: () => void
  onSaved: () => void
}

function RoomTaskModal({ propertyId, taskDate, templates, coreRooms, task, onClose, onSaved }: RoomTaskModalProps) {
  const [roomNumber, setRoomNumber] = useState(task?.room_number ?? '')
  const [priority, setPriority] = useState<RoomTaskPriority>(task?.priority ?? 'media')
  const [stayType, setStayType] = useState<RoomTaskStayType>(task?.stay_type ?? 'departure')
  const [stayNight, setStayNight] = useState(task?.stay_night ? String(task.stay_night) : '1')
  const [templateId, setTemplateId] = useState(task?.checklist_template_id ?? '')
  const [doNotDisturb, setDoNotDisturb] = useState(task?.do_not_disturb ?? false)
  const [windowStart, setWindowStart] = useState(task?.clean_window_start ?? '')
  const [windowEnd, setWindowEnd] = useState(task?.clean_window_end ?? '')
  const [note, setNote] = useState(task?.note ?? '')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!roomNumber.trim()) return
    setSubmitting(true)
    setError(null)
    try {
      const input = {
        room_number: roomNumber.trim(),
        priority,
        stay_type: stayType,
        stay_night: stayType === 'stayover' ? Math.max(1, Number(stayNight) || 1) : null,
        do_not_disturb: doNotDisturb,
        clean_window_start: doNotDisturb ? null : (windowStart || null),
        clean_window_end: doNotDisturb ? null : (windowEnd || null),
        checklist_template_id: templateId || null,
        note: note.trim(),
      }
      if (task) {
        await updateRoomTask(supabase, task.id, input)
      } else {
        await createRoomTask(supabase, propertyId, { ...input, task_date: taskDate })
      }
      onSaved()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : `Impossibile ${task ? 'salvare' : 'aggiungere'} la camera.`)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Modal
      open
      title={task ? `Modifica camera ${task.room_number}` : 'Aggiungi camera al giro di oggi'}
      onClose={onClose}
      footer={(
        <>
          <Button variant="secondary" onClick={onClose}>Annulla</Button>
          <Button variant="primary" type="submit" form="hk-add-room-form" disabled={submitting || !roomNumber.trim()}>{task ? 'Salva' : 'Aggiungi'}</Button>
        </>
      )}
    >
      <form className="modal-form" id="hk-add-room-form" onSubmit={submit}>
        {error ? <div className="shell-alert error" role="alert">{error}</div> : null}
        <label className="form-field"><span>Camera</span>
          {coreRooms.length > 0 ? (
            <Select id="hk-add-room" name="room_number" value={roomNumber} onChange={setRoomNumber}>
              <option value="">— Seleziona —</option>
              {coreRooms.map((r) => <option key={r.id} value={r.room_number}>{r.room_number}</option>)}
              {roomNumber && !coreRooms.some((r) => r.room_number === roomNumber) ? <option value={roomNumber}>{roomNumber}</option> : null}
            </Select>
          ) : (
            <input name="room_number" required maxLength={20} value={roomNumber} onChange={(e) => setRoomNumber(e.target.value)} placeholder="es. 204" />
          )}
        </label>
        <div className="dining-field-grid">
          <label className="form-field"><span>Tipo</span>
            <Select id="hk-add-stay-type" name="stay_type" value={stayType} onChange={(v) => setStayType(v as RoomTaskStayType)}>
              <option value="departure">Partenza (pulizia completa)</option>
              <option value="stayover">Fermata (ospite che resta)</option>
            </Select>
          </label>
          {stayType === 'stayover' ? (
            <label className="form-field"><span>Notte di soggiorno</span>
              <input type="number" min={1} value={stayNight} onChange={(e) => setStayNight(e.target.value)} />
            </label>
          ) : null}
        </div>
        <label className="form-field"><span>Priorità</span>
          <Select id="hk-add-priority" name="priority" value={priority} onChange={(v) => setPriority(v as RoomTaskPriority)}>
            {(Object.keys(ROOM_TASK_PRIORITY_LABELS) as RoomTaskPriority[]).map((p) => <option key={p} value={p}>{ROOM_TASK_PRIORITY_LABELS[p]}</option>)}
          </Select>
        </label>
        <label className="form-field"><span>Checklist</span>
          <Select id="hk-add-template" name="template" value={templateId} onChange={setTemplateId}>
            <option value="">Predefinita della struttura</option>
            {templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </Select>
        </label>
        <div className="form-field" style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Checkbox id="hk-add-dnd" checked={doNotDisturb} onCheckedChange={setDoNotDisturb} />
          <label htmlFor="hk-add-dnd">Non disturbare (esclusa dal giro di oggi)</label>
        </div>
        {!doNotDisturb ? (
          <div className="dining-field-grid">
            <label className="form-field"><span>Finestra oraria dalle</span><input type="time" value={windowStart} onChange={(e) => setWindowStart(e.target.value)} /></label>
            <label className="form-field"><span>alle</span><input type="time" value={windowEnd} onChange={(e) => setWindowEnd(e.target.value)} /></label>
          </div>
        ) : null}
        <label className="form-field"><span>Note</span>
          <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} rows={3} />
        </label>
        <AttachmentsSection propertyId={propertyId} entityType="room_task" entityId={task?.id ?? null} />
      </form>
    </Modal>
  )
}
