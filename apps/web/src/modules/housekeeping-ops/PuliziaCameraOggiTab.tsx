import { Fragment, useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { Button, Checkbox, Modal } from '@homisuite/ui'
import { Plus } from 'lucide-react'
import { Select } from '../../components/Select'
import { supabase } from '../../core/client'
import {
  completeRoomTask,
  createRoomTask,
  inspectRoomTask,
  listChecklistItems,
  listChecklistTemplates,
  listRoomChecklistOverrides,
  listRoomTasks,
  listStaffRoster,
  startRoomTask,
  subscribeToRoomTasks,
  toggleRoomTaskChecklistItem,
  updateRoomTaskAssignee,
  updateRoomTaskPriority,
} from './api'
import {
  ROOM_TASK_PRIORITY_LABELS,
  ROOM_TASK_PRIORITY_RANK,
  ROOM_TASK_STATUS_LABELS,
  type ChecklistItem,
  type ChecklistTemplate,
  type RoomChecklistOverride,
  type RoomTask,
  type RoomTaskPriority,
  type StaffRosterRow,
} from './types'

function todayIso(): string {
  return new Date().toISOString().slice(0, 10)
}

function minutesBetween(startIso: string, endIso: string): number {
  return Math.max(0, Math.round((new Date(endIso).getTime() - new Date(startIso).getTime()) / 60000))
}

function effectiveTemplateId(task: RoomTask, overridesByRoom: Map<string, RoomChecklistOverride>, defaultTemplateId: string | null): string | null {
  return task.checklist_template_id ?? overridesByRoom.get(task.room_number)?.template_id ?? defaultTemplateId
}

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
  const [addOpen, setAddOpen] = useState(false)
  const [savingId, setSavingId] = useState<string | null>(null)
  const taskDate = todayIso()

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

  useEffect(() => { void load() }, [load])
  useEffect(() => subscribeToRoomTasks(supabase, propertyId, () => void load()), [propertyId, load])

  const defaultTemplate = templates.find((t) => t.is_default) ?? null
  const overridesByRoom = useMemo(() => new Map(overrides.map((o) => [o.room_number, o])), [overrides])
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

  return (
    <div className="page-stack">
      <div className="hk-stat-row">
        <div className="hk-stat tone-amber"><span className="n">{stats.to_clean}</span><span className="l">Da pulire</span></div>
        <div className="hk-stat tone-accent"><span className="n">{stats.in_progress}</span><span className="l">In corso</span></div>
        <div className="hk-stat tone-green"><span className="n">{stats.cleaned}</span><span className="l">Pulite</span></div>
        <div className="hk-stat"><span className="n">{stats.inspected}</span><span className="l">Ispezionate</span></div>
        <div className="hk-stat tone-slate"><span className="n">{stats.dnd}</span><span className="l">Non disturbare</span></div>
      </div>

      <div className="shell-card">
        <div className="dining-grid-toolbar">
          <h2 style={{ margin: 0, fontSize: 15 }}>Camere di oggi</h2>
          {canManage ? (
            <Button variant="primary" onClick={() => setAddOpen(true)}><Plus size={15} /> Aggiungi camera</Button>
          ) : null}
        </div>
        {error ? <div className="shell-alert error" role="alert" style={{ margin: '0 20px 14px' }}>{error}</div> : null}
        {rowError ? <div className="shell-alert error" role="alert" style={{ margin: '0 20px 14px' }}>{rowError}</div> : null}
        {loading ? (
          <p style={{ padding: 20, color: 'var(--muted)', fontSize: 13 }}>Caricamento…</p>
        ) : tasks.length === 0 ? (
          <p style={{ padding: 20, color: 'var(--muted)', fontSize: 13 }}>Nessuna camera nel giro di oggi. Usa "Aggiungi camera" per iniziare.</p>
        ) : (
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
                {sortedTasks.map((task) => {
                  const templateId = effectiveTemplateId(task, overridesByRoom, defaultTemplate?.id ?? null)
                  const templateItems = templateId ? (itemsByTemplate.get(templateId) ?? []) : []
                  const expanded = expandedId === task.id
                  const disabled = savingId === task.id
                  const elapsedMinutes = task.status === 'in_progress' && task.started_at ? minutesBetween(task.started_at, new Date().toISOString()) : null
                  const doneAt = task.status === 'inspected' ? task.inspected_at : task.status === 'cleaned' ? task.completed_at : null
                  const durationMinutes = doneAt && task.started_at ? minutesBetween(task.started_at, doneAt) : null
                  return (
                    <Fragment key={task.id}>
                      <tr onClick={() => setExpandedId(expanded ? null : task.id)}>
                        <td>
                          {templateItems.length > 0 ? (
                            <button type="button" className="hk-expand-toggle" onClick={(e) => { e.stopPropagation(); setExpandedId(expanded ? null : task.id) }}>
                              {expanded ? '▾' : '▸'}
                            </button>
                          ) : null}
                        </td>
                        <td>{task.room_number}</td>
                        <td onClick={(e) => e.stopPropagation()}>
                          {canManage && !task.do_not_disturb ? (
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
                          {task.do_not_disturb ? (
                            <span className="hk-pill status-inspected">🚫 Non disturbare</span>
                          ) : (
                            <span className={`hk-pill status-${task.status}`}>{ROOM_TASK_STATUS_LABELS[task.status]}</span>
                          )}
                          {!task.do_not_disturb && task.clean_window_start && task.clean_window_end ? (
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
                        <td>{templateItems.length > 0 ? `${task.checked_item_ids.length}/${templateItems.length}` : '—'}</td>
                        <td>
                          {elapsedMinutes != null ? <span className="hk-time-badge is-live">⏱ {elapsedMinutes} min</span>
                            : durationMinutes != null ? <span className="hk-time-badge">✓ {durationMinutes} min</span>
                              : <span className="hk-time-badge">—</span>}
                        </td>
                        <td onClick={(e) => e.stopPropagation()}>
                          {task.do_not_disturb ? null
                            : task.status === 'to_clean' ? <Button variant="secondary" disabled={disabled} onClick={() => void withRowError(task.id, () => startRoomTask(supabase, task.id))}>Inizia pulizia</Button>
                              : task.status === 'in_progress' ? <Button variant="secondary" disabled={disabled} onClick={() => void withRowError(task.id, () => completeRoomTask(supabase, task.id))}>Completa</Button>
                                : task.status === 'cleaned' ? <Button variant="secondary" disabled={disabled} onClick={() => void withRowError(task.id, () => inspectRoomTask(supabase, task.id, null))}>Ispeziona</Button>
                                  : <span style={{ color: 'var(--muted)', fontSize: 12 }}>✓ OK</span>}
                        </td>
                      </tr>
                      {expanded && templateItems.length > 0 ? (
                        <tr className="hk-checklist-row">
                          <td colSpan={8}>
                            {task.note ? <p style={{ fontSize: 12.5, color: 'var(--muted)', marginBottom: 10 }}>{task.note}</p> : null}
                            <div className="hk-checklist-items">
                              {templateItems.map((item) => {
                                const checked = task.checked_item_ids.includes(item.id)
                                const inputId = `hk-item-${task.id}-${item.id}`
                                return (
                                  <label key={item.id} htmlFor={inputId} className={checked ? 'done' : undefined}>
                                    <Checkbox
                                      id={inputId}
                                      checked={checked}
                                      disabled={disabled}
                                      onCheckedChange={(next) => void withRowError(task.id, () => toggleRoomTaskChecklistItem(supabase, task, item.id, next))}
                                    />
                                    <span>{item.label}</span>
                                  </label>
                                )
                              })}
                            </div>
                          </td>
                        </tr>
                      ) : null}
                    </Fragment>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {addOpen ? (
        <AddRoomTaskModal
          propertyId={propertyId}
          taskDate={taskDate}
          templates={templates}
          onClose={() => setAddOpen(false)}
          onCreated={() => { setAddOpen(false); void load() }}
        />
      ) : null}
    </div>
  )
}

interface AddRoomTaskModalProps {
  propertyId: string
  taskDate: string
  templates: ChecklistTemplate[]
  onClose: () => void
  onCreated: () => void
}

function AddRoomTaskModal({ propertyId, taskDate, templates, onClose, onCreated }: AddRoomTaskModalProps) {
  const [roomNumber, setRoomNumber] = useState('')
  const [priority, setPriority] = useState<RoomTaskPriority>('media')
  const [templateId, setTemplateId] = useState('')
  const [doNotDisturb, setDoNotDisturb] = useState(false)
  const [windowStart, setWindowStart] = useState('')
  const [windowEnd, setWindowEnd] = useState('')
  const [note, setNote] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!roomNumber.trim()) return
    setSubmitting(true)
    setError(null)
    try {
      await createRoomTask(supabase, propertyId, {
        room_number: roomNumber.trim(),
        task_date: taskDate,
        priority,
        do_not_disturb: doNotDisturb,
        clean_window_start: doNotDisturb ? null : (windowStart || null),
        clean_window_end: doNotDisturb ? null : (windowEnd || null),
        checklist_template_id: templateId || null,
        note: note.trim(),
      })
      onCreated()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Impossibile aggiungere la camera.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Modal
      open
      title="Aggiungi camera al giro di oggi"
      onClose={onClose}
      footer={(
        <>
          <Button variant="secondary" onClick={onClose}>Annulla</Button>
          <Button variant="primary" type="submit" form="hk-add-room-form" disabled={submitting || !roomNumber.trim()}>Aggiungi</Button>
        </>
      )}
    >
      <form className="modal-form" id="hk-add-room-form" onSubmit={submit}>
        {error ? <div className="shell-alert error" role="alert">{error}</div> : null}
        <label className="form-field"><span>Camera</span>
          <input name="room_number" required maxLength={20} value={roomNumber} onChange={(e) => setRoomNumber(e.target.value)} placeholder="es. 204" />
        </label>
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
      </form>
    </Modal>
  )
}
