import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import {
  AlertTriangle, Bell, BedDouble, Briefcase, Check, ChevronDown, ExternalLink, GripVertical, Info, ListChecks, Plus, Star, Trash2, Wrench,
} from 'lucide-react'
import { supabase } from '../../core/client'
import { useModuleRuntime } from '../../core/ModuleRuntimeContext'
import { PageState } from '../../components/PageState'
import {
  createHandoverEntry, deleteHandoverEntry, listHandoverEntries, reorderHandoverEntries, setHandoverEntryType,
  setHandoverPriority, setHandoverRoomNumber, setHandoverStatus, setHandoverTitle, subscribeToHandoverEntries,
} from './api'
import type { HandoverDepartment, HandoverEntry, HandoverEntryType, HandoverPriority, ShiftPeriod } from './types'
import { useTodayOperations } from '../../pages/useTodayOperations'

// Keep-style checklist redesign (mockup approved 2026-12-30): one section
// per reparto plus a pinned "Generale" section, each a quick-add list
// instead of the previous multi-field form -- see the migration this ships
// with for why 'general' joined the department enum.
const DEPARTMENT_LABEL: Record<HandoverDepartment, string> = {
  general: 'Generale', reception: 'Reception', housekeeping: 'Housekeeping', maintenance: 'Manutenzione', porter: 'Portineria',
}
const ENTRY_TYPE_LABEL: Record<HandoverEntryType, string> = { info: 'Informazione', task: 'Da fare', alert: 'Attenzione' }
const PRIORITY_LABEL: Record<HandoverPriority, string> = { bassa: 'Bassa', media: 'Media', alta: 'Alta' }
const PRIORITY_ORDER: HandoverPriority[] = ['bassa', 'media', 'alta']
const ENTRY_TYPE_ORDER: HandoverEntryType[] = ['info', 'task', 'alert']
const REAL_DEPARTMENTS: { key: HandoverDepartment; icon: ReactNode }[] = [
  { key: 'reception', icon: <Bell size={16} /> },
  { key: 'housekeeping', icon: <BedDouble size={16} /> },
  { key: 'maintenance', icon: <Wrench size={16} /> },
  { key: 'porter', icon: <Briefcase size={16} /> },
]

function currentShiftPeriod(): ShiftPeriod {
  const hour = new Date().getHours()
  if (hour < 7) return 'notte'
  if (hour < 15) return 'mattina'
  if (hour < 23) return 'pomeriggio'
  return 'notte'
}

function entryIcon(entryType: HandoverEntryType) {
  if (entryType === 'alert') return <AlertTriangle size={13} />
  if (entryType === 'task') return <ListChecks size={13} />
  return <Info size={13} />
}

interface HandoverTabProps {
  propertyId: string
  canManage: boolean
}

interface RowHandlers {
  onToggleDone: (entry: HandoverEntry) => void
  onCyclePriority: (entry: HandoverEntry) => void
  onCycleType: (entry: HandoverEntry) => void
  onDelete: (entry: HandoverEntry) => void
  editingId: string | null
  editingValue: string
  onStartEdit: (entry: HandoverEntry) => void
  onEditingValueChange: (value: string) => void
  onCommitEdit: () => void
  addingRoomId: string | null
  roomDraft: string
  onStartAddRoom: (id: string) => void
  onRoomDraftChange: (value: string) => void
  onCommitRoom: () => void
  onDragStartRow: (id: string) => void
  onDropRow: (targetId: string) => void
}

function Row({ entry, canManage, draggable, handlers }: { entry: HandoverEntry; canManage: boolean; draggable: boolean; handlers: RowHandlers }) {
  const isDone = entry.status === 'resolved'
  const isEditing = handlers.editingId === entry.id
  const isAddingRoom = handlers.addingRoomId === entry.id

  function onEditKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Enter' || event.key === 'Escape') {
      event.preventDefault()
      handlers.onCommitEdit()
    }
  }
  function onRoomKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Enter') {
      event.preventDefault()
      handlers.onCommitRoom()
    }
  }

  return (
    <div
      className={`handover-row pri-${entry.priority} type-${entry.entry_type}${isDone ? ' done' : ''}`}
      draggable={draggable}
      onDragStart={() => handlers.onDragStartRow(entry.id)}
      onDragOver={(event) => event.preventDefault()}
      onDrop={() => handlers.onDropRow(entry.id)}
    >
      {draggable ? <GripVertical size={14} className="handover-row-handle" aria-hidden="true" /> : <span className="handover-row-handle-spacer" aria-hidden="true" />}
      <button type="button" className="handover-checkbox" aria-pressed={isDone} aria-label={isDone ? 'Segna come da fare' : 'Segna come completata'} disabled={!canManage} onClick={() => handlers.onToggleDone(entry)}>
        <Check size={11} />
      </button>
      <button type="button" className="handover-pri-dot" aria-label={`Priorità: ${PRIORITY_LABEL[entry.priority]}. Clicca per cambiare.`} disabled={!canManage} onClick={() => handlers.onCyclePriority(entry)} />
      <button type="button" className="handover-type-btn" aria-label={`Tipo: ${ENTRY_TYPE_LABEL[entry.entry_type]}. Clicca per cambiare.`} disabled={!canManage} onClick={() => handlers.onCycleType(entry)}>
        {entryIcon(entry.entry_type)}
      </button>
      <div className="handover-row-main">
        {isEditing ? (
          <input
            autoFocus
            className="handover-row-edit"
            maxLength={160}
            value={handlers.editingValue}
            onChange={(event) => handlers.onEditingValueChange(event.target.value)}
            onBlur={handlers.onCommitEdit}
            onKeyDown={onEditKeyDown}
          />
        ) : (
          <span className="handover-row-text" onClick={() => canManage && handlers.onStartEdit(entry)}>{entry.title}</span>
        )}
        {!isEditing ? (
          <span className="handover-row-meta">{entry.author?.full_name ?? 'Operatore'} · {new Date(entry.created_at).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })}</span>
        ) : null}
        {entry.room_number ? (
          <span className="room-chip">Camera {entry.room_number}</span>
        ) : isAddingRoom ? (
          <input
            autoFocus
            className="handover-room-edit"
            maxLength={16}
            placeholder="Numero camera"
            value={handlers.roomDraft}
            onChange={(event) => handlers.onRoomDraftChange(event.target.value)}
            onBlur={handlers.onCommitRoom}
            onKeyDown={onRoomKeyDown}
          />
        ) : canManage ? (
          <button type="button" className="handover-add-room" onClick={() => handlers.onStartAddRoom(entry.id)}>+ camera</button>
        ) : null}
      </div>
      {canManage ? (
        <button type="button" className="handover-delete" aria-label="Elimina" onClick={() => handlers.onDelete(entry)}><Trash2 size={13} /></button>
      ) : null}
    </div>
  )
}

function Section({
  deptKey, label, icon, open, done, showDone, onToggleShowDone, draft, onDraftChange, onAdd, canManage, handlers,
  addExpanded, addType, addPriority, addRoom, onToggleAddExpand, onCycleAddType, onCycleAddPriority, onAddRoomChange,
}: {
  deptKey: HandoverDepartment
  label: string
  icon: ReactNode
  open: HandoverEntry[]
  done: HandoverEntry[]
  showDone: boolean
  onToggleShowDone: () => void
  draft: string
  onDraftChange: (value: string) => void
  onAdd: () => void
  canManage: boolean
  handlers: RowHandlers
  addExpanded: boolean
  addType: HandoverEntryType
  addPriority: HandoverPriority
  addRoom: string
  onToggleAddExpand: () => void
  onCycleAddType: () => void
  onCycleAddPriority: () => void
  onAddRoomChange: (value: string) => void
}) {
  const isGeneral = deptKey === 'general'
  return (
    <section className={isGeneral ? 'handover-general-card' : 'shell-card handover-card'}>
      <div className="handover-card-head">
        {icon}
        <span className="handover-card-title">{label}</span>
        {isGeneral ? <span className="handover-general-tag">Visibile a tutti i reparti</span> : <span className="handover-card-count">{open.length} aperte</span>}
      </div>
      <div className="handover-rows">
        {open.map((entry) => <Row key={entry.id} entry={entry} canManage={canManage} draggable={canManage} handlers={handlers} />)}
      </div>
      {done.length > 0 ? (
        <>
          <button type="button" className={`handover-done-toggle${showDone ? ' open' : ''}`} aria-expanded={showDone} onClick={onToggleShowDone}>
            <ChevronDown size={13} /> {done.length} completate
          </button>
          {showDone ? (
            <div className="handover-rows">
              {done.map((entry) => <Row key={entry.id} entry={entry} canManage={canManage} draggable={false} handlers={handlers} />)}
            </div>
          ) : null}
        </>
      ) : null}
      {canManage ? (
        <div className={`handover-add-row pri-${addPriority} type-${addType}${addExpanded ? ' expanded' : ''}`}>
          <button
            type="button"
            className="handover-add-toggle"
            aria-expanded={addExpanded}
            aria-label={addExpanded ? 'Nascondi tipo, priorità e camera' : 'Imposta tipo, priorità e camera'}
            onClick={onToggleAddExpand}
          >
            <Plus size={13} />
          </button>
          {addExpanded ? (
            <>
              <button type="button" className="handover-pri-dot" aria-label={`Priorità: ${PRIORITY_LABEL[addPriority]}. Clicca per cambiare.`} onClick={onCycleAddPriority} />
              <button type="button" className="handover-type-btn" aria-label={`Tipo: ${ENTRY_TYPE_LABEL[addType]}. Clicca per cambiare.`} onClick={onCycleAddType}>
                {entryIcon(addType)}
              </button>
            </>
          ) : null}
          <input
            autoFocus={addExpanded}
            value={draft}
            maxLength={160}
            placeholder={isGeneral ? 'Nuova voce per tutti i reparti…' : 'Nuova voce…'}
            aria-label={`Aggiungi voce a ${label}`}
            onChange={(event) => onDraftChange(event.target.value)}
            onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); onAdd() } }}
          />
          {addExpanded ? (
            <input
              className="handover-room-edit"
              maxLength={16}
              placeholder="Camera"
              aria-label={`Numero camera per la nuova voce in ${label}`}
              value={addRoom}
              onChange={(event) => onAddRoomChange(event.target.value)}
              onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); onAdd() } }}
            />
          ) : null}
        </div>
      ) : null}
    </section>
  )
}

export function HandoverTab({ propertyId, canManage }: HandoverTabProps) {
  const runtime = useModuleRuntime()
  const { todoGroups } = useTodayOperations()
  const [entries, setEntries] = useState<HandoverEntry[]>([])
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading')
  const [error, setError] = useState<string | null>(null)
  const [formError, setFormError] = useState<string | null>(null)

  const [drafts, setDrafts] = useState<Record<HandoverDepartment, string>>({ general: '', reception: '', housekeeping: '', maintenance: '', porter: '' })
  const [showDone, setShowDone] = useState<Record<HandoverDepartment, boolean>>({ general: false, reception: false, housekeeping: false, maintenance: false, porter: false })
  const [addExpanded, setAddExpanded] = useState<Record<HandoverDepartment, boolean>>({ general: false, reception: false, housekeeping: false, maintenance: false, porter: false })
  const [addType, setAddType] = useState<Record<HandoverDepartment, HandoverEntryType>>({ general: 'info', reception: 'info', housekeeping: 'info', maintenance: 'info', porter: 'info' })
  const [addPriority, setAddPriority] = useState<Record<HandoverDepartment, HandoverPriority>>({ general: 'media', reception: 'media', housekeeping: 'media', maintenance: 'media', porter: 'media' })
  const [addRoom, setAddRoom] = useState<Record<HandoverDepartment, string>>({ general: '', reception: '', housekeeping: '', maintenance: '', porter: '' })
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editingValue, setEditingValue] = useState('')
  const [addingRoomId, setAddingRoomId] = useState<string | null>(null)
  const [roomDraft, setRoomDraft] = useState('')
  const dragIdRef = useRef<string | null>(null)

  async function reload() {
    try {
      const data = await listHandoverEntries(supabase, propertyId)
      setEntries(data)
      setState('ready')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
      setState('error')
    }
  }

  useEffect(() => {
    void reload()
    const unsubscribe = subscribeToHandoverEntries(supabase, propertyId, () => void reload())
    return unsubscribe
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [propertyId])

  async function addQuick(dept: HandoverDepartment) {
    const text = drafts[dept].trim()
    if (!text) return
    const entryType = addType[dept]
    const priority = addPriority[dept]
    const roomNumber = addRoom[dept].trim() || null
    setDrafts((current) => ({ ...current, [dept]: '' }))
    setAddExpanded((current) => ({ ...current, [dept]: false }))
    setAddType((current) => ({ ...current, [dept]: 'info' }))
    setAddPriority((current) => ({ ...current, [dept]: 'media' }))
    setAddRoom((current) => ({ ...current, [dept]: '' }))
    try {
      await createHandoverEntry(supabase, propertyId, runtime.profile?.id ?? null, {
        shift_period: currentShiftPeriod(),
        department: dept,
        entry_type: entryType,
        priority,
        title: text,
        body: null,
        room_number: roomNumber,
        due_at: null,
      })
      // Don't wait on the realtime round-trip to show the author's own new
      // entry -- refetch right away; the subscription still covers other clients.
      await reload()
    } catch (cause) {
      setDrafts((current) => ({ ...current, [dept]: text }))
      setAddType((current) => ({ ...current, [dept]: entryType }))
      setAddPriority((current) => ({ ...current, [dept]: priority }))
      setAddRoom((current) => ({ ...current, [dept]: roomNumber ?? '' }))
      setFormError(cause instanceof Error ? cause.message : String(cause))
    }
  }

  function toggleAddExpand(dept: HandoverDepartment) {
    setAddExpanded((current) => ({ ...current, [dept]: !current[dept] }))
  }

  function cycleAddType(dept: HandoverDepartment) {
    setAddType((current) => ({ ...current, [dept]: ENTRY_TYPE_ORDER[(ENTRY_TYPE_ORDER.indexOf(current[dept]) + 1) % ENTRY_TYPE_ORDER.length]! }))
  }

  function cycleAddPriority(dept: HandoverDepartment) {
    setAddPriority((current) => ({ ...current, [dept]: PRIORITY_ORDER[(PRIORITY_ORDER.indexOf(current[dept]) + 1) % PRIORITY_ORDER.length]! }))
  }

  function setAddRoomDraft(dept: HandoverDepartment, value: string) {
    setAddRoom((current) => ({ ...current, [dept]: value }))
  }

  async function toggleDone(entry: HandoverEntry) {
    const next = entry.status === 'resolved' ? 'open' : 'resolved'
    try {
      await setHandoverStatus(supabase, entry.id, next, runtime.profile?.id ?? null)
      await reload()
    } catch (cause) {
      setFormError(cause instanceof Error ? cause.message : String(cause))
    }
  }

  async function cyclePriority(entry: HandoverEntry) {
    const next = PRIORITY_ORDER[(PRIORITY_ORDER.indexOf(entry.priority) + 1) % PRIORITY_ORDER.length]!
    try {
      await setHandoverPriority(supabase, entry.id, next)
      await reload()
    } catch (cause) {
      setFormError(cause instanceof Error ? cause.message : String(cause))
    }
  }

  async function cycleType(entry: HandoverEntry) {
    const next = ENTRY_TYPE_ORDER[(ENTRY_TYPE_ORDER.indexOf(entry.entry_type) + 1) % ENTRY_TYPE_ORDER.length]!
    try {
      await setHandoverEntryType(supabase, entry.id, next)
      await reload()
    } catch (cause) {
      setFormError(cause instanceof Error ? cause.message : String(cause))
    }
  }

  async function remove(entry: HandoverEntry) {
    try {
      await deleteHandoverEntry(supabase, entry.id)
      await reload()
    } catch (cause) {
      setFormError(cause instanceof Error ? cause.message : String(cause))
    }
  }

  function startEdit(entry: HandoverEntry) {
    setEditingId(entry.id)
    setEditingValue(entry.title)
  }

  async function commitEdit() {
    const id = editingId
    const value = editingValue.trim()
    setEditingId(null)
    if (!id || !value) return
    try {
      await setHandoverTitle(supabase, id, value)
      await reload()
    } catch (cause) {
      setFormError(cause instanceof Error ? cause.message : String(cause))
    }
  }

  function startAddRoom(id: string) {
    setAddingRoomId(id)
    setRoomDraft('')
  }

  async function commitRoom() {
    const id = addingRoomId
    const value = roomDraft.trim()
    setAddingRoomId(null)
    if (!id || !value) return
    try {
      await setHandoverRoomNumber(supabase, id, value)
      await reload()
    } catch (cause) {
      setFormError(cause instanceof Error ? cause.message : String(cause))
    }
  }

  function dropRow(dept: HandoverDepartment, targetId: string) {
    const draggedId = dragIdRef.current
    dragIdRef.current = null
    if (!draggedId || draggedId === targetId) return
    const openIds = entries.filter((entry) => entry.department === dept && entry.status !== 'resolved').map((entry) => entry.id)
    const fromIdx = openIds.indexOf(draggedId)
    const toIdx = openIds.indexOf(targetId)
    if (fromIdx < 0 || toIdx < 0) return
    const reordered = [...openIds]
    reordered.splice(fromIdx, 1)
    reordered.splice(toIdx, 0, draggedId)
    void reorderHandoverEntries(supabase, reordered)
      .then(() => reload())
      .catch((cause) => setFormError(cause instanceof Error ? cause.message : String(cause)))
  }

  const urgentFromModules = todoGroups.filter((group) => group.urgent)

  if (state === 'loading') return <PageState kind="loading" title="Caricamento consegne…" />
  if (state === 'error') return <PageState kind="error" title="Impossibile caricare le consegne." description={error ?? undefined} />

  function handlersFor(dept: HandoverDepartment): RowHandlers {
    return {
      onToggleDone: (entry) => void toggleDone(entry),
      onCyclePriority: (entry) => void cyclePriority(entry),
      onCycleType: (entry) => void cycleType(entry),
      onDelete: (entry) => void remove(entry),
      editingId,
      editingValue,
      onStartEdit: startEdit,
      onEditingValueChange: setEditingValue,
      onCommitEdit: () => void commitEdit(),
      addingRoomId,
      roomDraft,
      onStartAddRoom: startAddRoom,
      onRoomDraftChange: setRoomDraft,
      onCommitRoom: () => void commitRoom(),
      onDragStartRow: (id) => { dragIdRef.current = id },
      onDropRow: (targetId) => dropRow(dept, targetId),
    }
  }

  const generalAll = entries.filter((entry) => entry.department === 'general')
  const generalOpen = generalAll.filter((entry) => entry.status !== 'resolved')
  const generalDone = generalAll.filter((entry) => entry.status === 'resolved')

  return (
    <div className="page-stack">
      {formError ? <p className="shell-alert error" role="alert">{formError}</p> : null}

      <Section
        deptKey="general"
        label={DEPARTMENT_LABEL.general}
        icon={<Star size={16} />}
        open={generalOpen}
        done={generalDone}
        showDone={showDone.general}
        onToggleShowDone={() => setShowDone((current) => ({ ...current, general: !current.general }))}
        draft={drafts.general}
        onDraftChange={(value) => setDrafts((current) => ({ ...current, general: value }))}
        onAdd={() => void addQuick('general')}
        canManage={canManage}
        handlers={handlersFor('general')}
        addExpanded={addExpanded.general}
        addType={addType.general}
        addPriority={addPriority.general}
        addRoom={addRoom.general}
        onToggleAddExpand={() => toggleAddExpand('general')}
        onCycleAddType={() => cycleAddType('general')}
        onCycleAddPriority={() => cycleAddPriority('general')}
        onAddRoomChange={(value) => setAddRoomDraft('general', value)}
      />

      <div className="handover-board">
        {REAL_DEPARTMENTS.map(({ key, icon }) => {
          const all = entries.filter((entry) => entry.department === key)
          const open = all.filter((entry) => entry.status !== 'resolved')
          const done = all.filter((entry) => entry.status === 'resolved')
          return (
            <Section
              key={key}
              deptKey={key}
              label={DEPARTMENT_LABEL[key]}
              icon={icon}
              open={open}
              done={done}
              showDone={showDone[key]}
              onToggleShowDone={() => setShowDone((current) => ({ ...current, [key]: !current[key] }))}
              draft={drafts[key]}
              onDraftChange={(value) => setDrafts((current) => ({ ...current, [key]: value }))}
              onAdd={() => void addQuick(key)}
              canManage={canManage}
              handlers={handlersFor(key)}
              addExpanded={addExpanded[key]}
              addType={addType[key]}
              addPriority={addPriority[key]}
              addRoom={addRoom[key]}
              onToggleAddExpand={() => toggleAddExpand(key)}
              onCycleAddType={() => cycleAddType(key)}
              onCycleAddPriority={() => cycleAddPriority(key)}
              onAddRoomChange={(value) => setAddRoomDraft(key, value)}
            />
          )
        })}
      </div>

      {urgentFromModules.length > 0 ? (
        <section className="shell-card" style={{ padding: 16 }}>
          <h2 style={{ marginTop: 0 }}>Urgenze dai moduli</h2>
          <p className="muted" style={{ marginTop: -8 }}>Voci urgenti già aperte in altri moduli -- non duplicate qui, solo richiamate.</p>
          <ul className="handover-list">
            {urgentFromModules.flatMap((group) => group.items.map((item) => (
              <li key={`${group.key}:${item.id}`} className="handover-item status-open priority-alta">
                <div className="handover-item-icon"><AlertTriangle size={15} /></div>
                <div className="handover-item-body">
                  <p className="handover-item-title">{item.summary}</p>
                  <p className="handover-item-meta">{group.label}</p>
                </div>
                <a className="handover-item-open" href={item.openHref} target="_blank" rel="noreferrer"><ExternalLink size={15} /></a>
              </li>
            )))}
          </ul>
        </section>
      ) : null}
    </div>
  )
}
