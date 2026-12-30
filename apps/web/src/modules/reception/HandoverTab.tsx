import { useEffect, useState } from 'react'
import { AlertTriangle, CheckCircle2, Circle, ExternalLink, Info, ListChecks, Trash2 } from 'lucide-react'
import { Button, DatePicker } from '@homisuite/ui'
import { supabase } from '../../core/client'
import { useModuleRuntime } from '../../core/ModuleRuntimeContext'
import { Select } from '../../components/Select'
import { PageState } from '../../components/PageState'
import {
  createHandoverEntry, deleteHandoverEntry, listHandoverEntries, setHandoverStatus, subscribeToHandoverEntries,
} from './api'
import type { HandoverDepartment, HandoverEntry, HandoverEntryType, HandoverPriority, ShiftPeriod } from './types'
import { useTodayOperations } from '../../pages/useTodayOperations'

const SHIFT_PERIOD_LABEL: Record<ShiftPeriod, string> = { mattina: 'Mattina', pomeriggio: 'Pomeriggio', notte: 'Notte' }
const DEPARTMENT_LABEL: Record<HandoverDepartment, string> = { reception: 'Reception', housekeeping: 'Housekeeping', maintenance: 'Manutenzione', porter: 'Portineria' }
const ENTRY_TYPE_LABEL: Record<HandoverEntryType, string> = { info: 'Informazione', task: 'Da fare', alert: 'Attenzione' }
const PRIORITY_LABEL: Record<HandoverPriority, string> = { bassa: 'Bassa', media: 'Media', alta: 'Alta' }

function currentShiftPeriod(): ShiftPeriod {
  const hour = new Date().getHours()
  if (hour < 7) return 'notte'
  if (hour < 15) return 'mattina'
  if (hour < 23) return 'pomeriggio'
  return 'notte'
}

function entryIcon(entryType: HandoverEntryType) {
  if (entryType === 'alert') return <AlertTriangle size={15} />
  if (entryType === 'task') return <ListChecks size={15} />
  return <Info size={15} />
}

interface HandoverTabProps {
  propertyId: string
  canManage: boolean
}

export function HandoverTab({ propertyId, canManage }: HandoverTabProps) {
  const runtime = useModuleRuntime()
  const { todoGroups } = useTodayOperations()
  const [entries, setEntries] = useState<HandoverEntry[]>([])
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading')
  const [error, setError] = useState<string | null>(null)

  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [shiftPeriod, setShiftPeriod] = useState<ShiftPeriod>(currentShiftPeriod())
  const [department, setDepartment] = useState<HandoverDepartment>('reception')
  const [entryType, setEntryType] = useState<HandoverEntryType>('info')
  const [priority, setPriority] = useState<HandoverPriority>('media')
  const [roomNumber, setRoomNumber] = useState('')
  const [dueDate, setDueDate] = useState('')
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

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

  async function submit() {
    if (!title.trim()) return
    setSaving(true)
    setFormError(null)
    try {
      await createHandoverEntry(supabase, propertyId, runtime.profile?.id ?? null, {
        shift_period: shiftPeriod,
        department,
        entry_type: entryType,
        priority,
        title: title.trim(),
        body: body.trim() || null,
        room_number: roomNumber.trim() || null,
        due_at: dueDate ? `${dueDate}T00:00:00.000Z` : null,
      })
      setTitle('')
      setBody('')
      setRoomNumber('')
      setDueDate('')
    } catch (cause) {
      setFormError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setSaving(false)
    }
  }

  async function act(entry: HandoverEntry, next: 'acknowledged' | 'resolved' | 'open') {
    try {
      await setHandoverStatus(supabase, entry.id, next, runtime.profile?.id ?? null)
    } catch (cause) {
      setFormError(cause instanceof Error ? cause.message : String(cause))
    }
  }

  async function remove(entry: HandoverEntry) {
    try {
      await deleteHandoverEntry(supabase, entry.id)
    } catch (cause) {
      setFormError(cause instanceof Error ? cause.message : String(cause))
    }
  }

  const urgentFromModules = todoGroups.filter((group) => group.urgent)

  if (state === 'loading') return <PageState kind="loading" title="Caricamento consegne…" />
  if (state === 'error') return <PageState kind="error" title="Impossibile caricare le consegne." description={error ?? undefined} />

  return (
    <div className="page-stack">
      {canManage ? (
        <section className="shell-card" style={{ padding: 16 }}>
          <h2 style={{ marginTop: 0 }}>Nuova consegna</h2>
          <div className="modal-form">
            <label className="form-field"><span>Titolo</span>
              <input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={160} placeholder="Es. Ospite camera 204 attende risposta allergia" />
            </label>
            <label className="form-field"><span>Dettagli</span>
              <textarea value={body} onChange={(event) => setBody(event.target.value)} rows={2} />
            </label>
            <label className="form-field"><span>Turno</span>
              <Select id="handover-shift" name="shift_period" value={shiftPeriod} onChange={(value) => setShiftPeriod(value as ShiftPeriod)}>
                {Object.entries(SHIFT_PERIOD_LABEL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </Select>
            </label>
            <label className="form-field"><span>Reparto</span>
              <Select id="handover-department" name="department" value={department} onChange={(value) => setDepartment(value as HandoverDepartment)}>
                {Object.entries(DEPARTMENT_LABEL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </Select>
            </label>
            <label className="form-field"><span>Tipo</span>
              <Select id="handover-type" name="entry_type" value={entryType} onChange={(value) => setEntryType(value as HandoverEntryType)}>
                {Object.entries(ENTRY_TYPE_LABEL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </Select>
            </label>
            <label className="form-field"><span>Priorità</span>
              <Select id="handover-priority" name="priority" value={priority} onChange={(value) => setPriority(value as HandoverPriority)}>
                {Object.entries(PRIORITY_LABEL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </Select>
            </label>
            <label className="form-field"><span>Camera (opzionale)</span>
              <input value={roomNumber} onChange={(event) => setRoomNumber(event.target.value)} placeholder="Es. 204" />
            </label>
            <label className="form-field"><span>Scadenza (opzionale)</span>
              <DatePicker value={dueDate} onChange={setDueDate} ariaLabel="Scadenza consegna" />
            </label>
          </div>
          {formError ? <p className="shell-alert error" role="alert" style={{ marginTop: 10 }}>{formError}</p> : null}
          <Button onClick={() => void submit()} disabled={saving || !title.trim()} style={{ marginTop: 10 }}>
            {saving ? 'Salvataggio…' : 'Aggiungi consegna'}
          </Button>
        </section>
      ) : null}

      <section className="shell-card" style={{ padding: 16 }}>
        <h2 style={{ marginTop: 0 }}>Consegne</h2>
        {entries.length === 0 ? (
          <p className="muted">Nessuna consegna registrata.</p>
        ) : (
          <ul className="handover-list">
            {entries.map((entry) => (
              <li key={entry.id} className={`handover-item status-${entry.status} priority-${entry.priority}`}>
                <div className="handover-item-icon">{entryIcon(entry.entry_type)}</div>
                <div className="handover-item-body">
                  <p className="handover-item-title">{entry.title}</p>
                  {entry.body ? <p className="handover-item-detail">{entry.body}</p> : null}
                  <p className="handover-item-meta">
                    {SHIFT_PERIOD_LABEL[entry.shift_period]} · {DEPARTMENT_LABEL[entry.department]} · Priorità {PRIORITY_LABEL[entry.priority].toLowerCase()}
                    {entry.room_number ? ` · Camera ${entry.room_number}` : ''}
                  </p>
                </div>
                {canManage ? (
                  <div className="handover-item-actions">
                    {entry.status !== 'acknowledged' ? (
                      <Button variant="ghost" onClick={() => void act(entry, 'acknowledged')} title="Presa visione"><Circle size={15} /></Button>
                    ) : null}
                    {entry.status !== 'resolved' ? (
                      <Button variant="ghost" onClick={() => void act(entry, 'resolved')} title="Segna come risolto"><CheckCircle2 size={15} /></Button>
                    ) : (
                      <Button variant="ghost" onClick={() => void act(entry, 'open')} title="Riapri">Riapri</Button>
                    )}
                    <Button variant="ghost" onClick={() => void remove(entry)} title="Elimina"><Trash2 size={15} /></Button>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>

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
