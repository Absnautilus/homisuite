import { Fragment, useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { Button, DatePicker, IconButton, Modal, TimePicker, useUndo } from '@homisuite/ui'
import { Check, ChevronLeft, ChevronRight, ClipboardCheck, Plus, Sparkles, Wrench, X } from 'lucide-react'
import { FullscreenableCard } from '../../components/FullscreenableCard'
import { Select } from '../../components/Select'
import { useConfirm } from '../../components/ConfirmDialog'
import { supabase } from '../../core/client'
import { useIsMobile } from '../../lib/useIsMobile'
import {
  createCalendarActivity,
  deleteCalendarActivity,
  listCalendarActivities,
  listStaffRoster,
  restoreCalendarActivity,
  setCalendarActivityDone,
  subscribeToCalendarActivities,
  updateCalendarActivity,
  type CalendarActivityInput,
} from './api'
import { addDays, addMonths, monthGrid, occurrencesBetween, overdueDate } from './calendar'
import {
  CALENDAR_KIND_LABELS,
  CALENDAR_RECURRENCE_LABELS,
  type CalendarActivity,
  type CalendarActivityKind,
  type CalendarRecurrence,
  type StaffRosterRow,
} from './types'
import './calendario.css'

const KINDS = Object.keys(CALENDAR_KIND_LABELS) as CalendarActivityKind[]
const KIND_ICON = { manutenzione: Wrench, pulizia_profonda: Sparkles, check_struttura: ClipboardCheck }
const WEEKDAYS = ['Lun', 'Mar', 'Mer', 'Gio', 'Ven', 'Sab', 'Dom']

interface Occurrence {
  activity: CalendarActivity
  date: string
  done: boolean
}

function localToday(): string {
  const now = new Date()
  return [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-')
}

function formatDate(iso: string, options: Intl.DateTimeFormatOptions): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString('it-IT', { ...options, timeZone: 'UTC' })
}
const longDate = (iso: string) => formatDate(iso, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })

function placeLabel(activity: CalendarActivity): string {
  if (activity.room_number) return `Camera ${activity.room_number}`
  return activity.area ?? 'Tutta la struttura'
}

export function CalendarioTab({ propertyId, canManage }: { propertyId: string; canManage: boolean }) {
  const isMobile = useIsMobile()
  const today = localToday()
  const [activities, setActivities] = useState<CalendarActivity[]>([])
  const [roster, setRoster] = useState<StaffRosterRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [month, setMonth] = useState(today.slice(0, 7))
  const [kind, setKind] = useState<CalendarActivityKind | null>(null)
  const [detail, setDetail] = useState<{ id: string; date: string } | null>(null)
  const [form, setForm] = useState<{ activity: CalendarActivity | null; date: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [confirmDialog, confirm] = useConfirm()
  const pushUndo = useUndo()

  const load = useCallback(async () => {
    try {
      const [nextActivities, nextRoster] = await Promise.all([
        listCalendarActivities(supabase, propertyId),
        listStaffRoster(supabase, propertyId),
      ])
      setActivities(nextActivities)
      setRoster(nextRoster)
      setError(null)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Impossibile caricare il calendario.')
    } finally {
      setLoading(false)
    }
  }, [propertyId])

  useEffect(() => { void load() }, [load])
  useEffect(() => subscribeToCalendarActivities(supabase, propertyId, () => void load()), [propertyId, load])

  const visible = useMemo(() => (kind ? activities.filter((a) => a.kind === kind) : activities), [activities, kind])
  const days = useMemo(() => monthGrid(month), [month])

  const between = useCallback((from: string, to: string): Occurrence[] => visible
    .flatMap((activity) => occurrencesBetween(activity, from, to).map((date) => ({ activity, date, done: activity.completed_dates.includes(date) })))
    .sort((a, b) => a.date.localeCompare(b.date) || (a.activity.start_time ?? '').localeCompare(b.activity.start_time ?? '') || a.activity.title.localeCompare(b.activity.title)), [visible])

  const byDay = useMemo(() => {
    const result = new Map<string, Occurrence[]>()
    for (const occurrence of between(days[0], days[days.length - 1])) {
      result.set(occurrence.date, [...(result.get(occurrence.date) ?? []), occurrence])
    }
    return result
  }, [between, days])

  const overdue = useMemo(() => visible
    .flatMap((activity) => {
      const date = overdueDate(activity, today)
      return date ? [{ activity, date, done: false }] : []
    })
    .sort((a, b) => a.date.localeCompare(b.date)), [visible, today])
  const openToday = between(today, today).filter((o) => !o.done).length
  const openNext = between(addDays(today, 1), addDays(today, 7)).filter((o) => !o.done).length

  // Looked up live, so a change made elsewhere shows in the open detail.
  const detailActivity = detail ? activities.find((a) => a.id === detail.id) ?? null : null

  async function run(action: () => Promise<void>, fallback: string) {
    setBusy(true)
    setError(null)
    try {
      await action()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : fallback)
    } finally {
      setBusy(false)
    }
  }

  function toggleDone({ activity, date, done }: Occurrence) {
    return run(async () => {
      await setCalendarActivityDone(supabase, activity.id, date, !done)
      pushUndo({
        message: done ? `"${activity.title}" riaperta.` : `"${activity.title}" completata.`,
        undo: async () => {
          await setCalendarActivityDone(supabase, activity.id, date, done)
          await load()
        },
      })
      await load()
    }, 'Impossibile aggiornare l’attività.')
  }

  async function onDelete(activity: CalendarActivity) {
    const confirmed = await confirm({
      title: 'Eliminare l’attività?',
      description: activity.recurrence === 'none'
        ? `"${activity.title}" verrà rimossa dal calendario.`
        : `"${activity.title}" verrà rimossa con tutte le sue ripetizioni, comprese quelle già completate. Per fermarla e tenere lo storico, imposta invece una data di fine.`,
      confirmLabel: 'Elimina',
    })
    if (!confirmed) return
    await run(async () => {
      await deleteCalendarActivity(supabase, activity.id)
      setDetail(null)
      pushUndo({
        message: `"${activity.title}" eliminata.`,
        undo: async () => {
          await restoreCalendarActivity(supabase, activity)
          await load()
        },
      })
      await load()
    }, 'Impossibile eliminare l’attività.')
  }

  function renderRow(occurrence: Occurrence, showDate: boolean) {
    const { activity, date, done } = occurrence
    const Icon = KIND_ICON[activity.kind]
    return (
      <div key={`${activity.id}-${date}`} className="hk-cal-row">
        <button
          type="button"
          className={`flag-checkbox${done ? ' is-checked' : ''}`}
          aria-pressed={done}
          aria-label={`${done ? 'Riapri' : 'Segna completata'}: ${activity.title}`}
          disabled={!canManage || busy}
          onClick={() => void toggleDone(occurrence)}
        >
          {done ? <Check size={13} /> : null}
        </button>
        <button type="button" className="hk-cal-row-main" onClick={() => setDetail({ id: activity.id, date })}>
          <strong>{activity.title}</strong>
          <span>{[showDate ? formatDate(date, { day: 'numeric', month: 'long' }) : null, activity.start_time?.slice(0, 5), placeLabel(activity)].filter(Boolean).join(' · ')}</span>
        </button>
        <span className={`hk-pill has-icon kind-${activity.kind}`}><Icon size={12} /> {CALENDAR_KIND_LABELS[activity.kind]}</span>
      </div>
    )
  }

  const monthDays = days.filter((day) => day.startsWith(month) && byDay.has(day))
  const newDate = today.startsWith(month) ? today : `${month}-01`

  return (
    <div className="page-stack">
      <div className="hk-stat-row">
        <div className="hk-stat tone-red"><span className="n">{overdue.length}</span><span className="l">In ritardo</span></div>
        <div className="hk-stat tone-accent"><span className="n">{openToday}</span><span className="l">Oggi</span></div>
        <div className="hk-stat tone-amber"><span className="n">{openNext}</span><span className="l">Prossimi 7 giorni</span></div>
      </div>

      {error && !form ? <div className="shell-alert error" role="alert">{error}</div> : null}

      {overdue.length > 0 ? (
        <FullscreenableCard label="In ritardo">
          <div className="dining-grid-toolbar"><h2 style={{ margin: 0, fontSize: 15, flex: 1 }}>In ritardo</h2></div>
          <div className="hk-cal-list">{overdue.map((occurrence) => renderRow(occurrence, true))}</div>
        </FullscreenableCard>
      ) : null}

      <FullscreenableCard label="Calendario">
        <div className="dining-grid-toolbar">
          <IconButton tone="neutral" label="Mese precedente" icon={ChevronLeft} onClick={() => setMonth(addMonths(`${month}-01`, -1).slice(0, 7))} />
          <h2 className="hk-cal-month" aria-live="polite">{formatDate(`${month}-01`, { month: 'long', year: 'numeric' })}</h2>
          <IconButton tone="neutral" label="Mese successivo" icon={ChevronRight} onClick={() => setMonth(addMonths(`${month}-01`, 1).slice(0, 7))} />
          <Button variant="secondary" disabled={today.startsWith(month)} onClick={() => setMonth(today.slice(0, 7))}>Oggi</Button>
          <div className="hk-cal-spacer" />
          <div className="hk-chip-group" role="group" aria-label="Filtra per tipo">
            {KINDS.map((k) => (
              <button key={k} type="button" className={`hk-chip${kind === k ? ' active' : ''}`} aria-pressed={kind === k} onClick={() => setKind(kind === k ? null : k)}>{CALENDAR_KIND_LABELS[k]}</button>
            ))}
          </div>
          {canManage ? <Button variant="primary" onClick={() => setForm({ activity: null, date: newDate })}><Plus size={15} /> Nuova attività</Button> : null}
        </div>

        {loading ? (
          <p style={{ padding: 20, color: 'var(--muted)', fontSize: 13 }}>Caricamento…</p>
        ) : isMobile ? (
          monthDays.length === 0 ? (
            <p style={{ padding: 20, color: 'var(--muted)', fontSize: 13 }}>Nessuna attività in questo mese.</p>
          ) : (
            <div className="hk-cal-list">
              {monthDays.map((day) => (
                <Fragment key={day}>
                  <h3>{formatDate(day, { weekday: 'long', day: 'numeric', month: 'long' })}</h3>
                  {byDay.get(day)?.map((occurrence) => renderRow(occurrence, false))}
                </Fragment>
              ))}
            </div>
          )
        ) : (
          <>
            <div className="hk-cal-grid" aria-hidden="true">{WEEKDAYS.map((label) => <div key={label} className="hk-cal-weekday">{label}</div>)}</div>
            <div className="hk-cal-grid">
              {days.map((day) => (
                <div key={day} className={`hk-cal-day${day.startsWith(month) ? '' : ' is-outside'}${day === today ? ' is-today' : ''}`}>
                  <div className="hk-cal-dayhead">
                    <time className="hk-cal-daynum" dateTime={day} aria-label={longDate(day)}>{Number(day.slice(8))}</time>
                    {canManage ? <button type="button" className="hk-cal-add" aria-label={`Nuova attività il ${longDate(day)}`} onClick={() => setForm({ activity: null, date: day })}><Plus size={14} /></button> : null}
                  </div>
                  {byDay.get(day)?.map(({ activity, done }) => {
                    const Icon = KIND_ICON[activity.kind]
                    const late = !done && overdue.some((o) => o.activity.id === activity.id && o.date === day)
                    return (
                      <button
                        key={activity.id}
                        type="button"
                        className={`hk-cal-chip kind-${activity.kind}${done ? ' is-done' : ''}${late ? ' is-late' : ''}`}
                        title={`${activity.title} · ${placeLabel(activity)}${done ? ' · Completata' : late ? ' · In ritardo' : ''}`}
                        onClick={() => setDetail({ id: activity.id, date: day })}
                      >
                        {done ? <Check size={12} /> : <Icon size={12} />}
                        <span>{activity.start_time ? `${activity.start_time.slice(0, 5)} ` : ''}{activity.title}</span>
                      </button>
                    )
                  })}
                </div>
              ))}
            </div>
          </>
        )}
      </FullscreenableCard>

      {detail && detailActivity && !form ? (
        <ActivityDetail
          occurrence={{ activity: detailActivity, date: detail.date, done: detailActivity.completed_dates.includes(detail.date) }}
          assignee={roster.find((s) => s.id === detailActivity.assigned_staff_id)?.name ?? null}
          canManage={canManage}
          busy={busy}
          error={error}
          onClose={() => { setDetail(null); setError(null) }}
          onToggle={(occurrence) => void toggleDone(occurrence)}
          onEdit={() => setForm({ activity: detailActivity, date: detailActivity.scheduled_date })}
          onDelete={() => void onDelete(detailActivity)}
        />
      ) : null}
      {form ? (
        <ActivityForm
          propertyId={propertyId}
          activity={form.activity}
          initialDate={form.date}
          roster={roster}
          onClose={() => setForm(null)}
          onSaved={() => { setForm(null); setDetail(null) }}
          reload={load}
        />
      ) : null}
      {confirmDialog}
    </div>
  )
}

function ActivityDetail({ occurrence, assignee, canManage, busy, error, onClose, onToggle, onEdit, onDelete }: {
  occurrence: Occurrence
  assignee: string | null
  canManage: boolean
  busy: boolean
  error: string | null
  onClose: () => void
  onToggle: (occurrence: Occurrence) => void
  onEdit: () => void
  onDelete: () => void
}) {
  const { activity, date, done } = occurrence
  return (
    <Modal open title={activity.title} onClose={onClose} footer={canManage ? (
      <>
        <Button variant="secondary" disabled={busy} onClick={onDelete}>Elimina</Button>
        <Button variant="secondary" disabled={busy} onClick={onEdit}>Modifica</Button>
        <Button variant="primary" disabled={busy} onClick={() => onToggle(occurrence)}>{done ? 'Riapri' : 'Segna completata'}</Button>
      </>
    ) : undefined}>
      {error ? <div className="shell-alert error" role="alert">{error}</div> : null}
      <dl className="hk-cal-detail">
        <dt>Tipo</dt><dd>{CALENDAR_KIND_LABELS[activity.kind]}</dd>
        <dt>Quando</dt><dd>{longDate(date)}{activity.start_time ? `, ${activity.start_time.slice(0, 5)}` : ''}</dd>
        <dt>Dove</dt><dd>{placeLabel(activity)}</dd>
        <dt>Assegnata a</dt><dd>{assignee ?? '—'}</dd>
        <dt>Ripetizione</dt><dd>{CALENDAR_RECURRENCE_LABELS[activity.recurrence]}{activity.recurrence_until ? `, fino al ${formatDate(activity.recurrence_until, { day: 'numeric', month: 'long', year: 'numeric' })}` : ''}</dd>
        <dt>Stato</dt><dd>{done ? 'Completata' : 'Da fare'}</dd>
        {activity.note ? <><dt>Note</dt><dd>{activity.note}</dd></> : null}
      </dl>
    </Modal>
  )
}

function ActivityForm({ propertyId, activity, initialDate, roster, onClose, onSaved, reload }: {
  propertyId: string
  activity: CalendarActivity | null
  initialDate: string
  roster: StaffRosterRow[]
  onClose: () => void
  onSaved: () => void
  reload: () => Promise<void>
}) {
  const [kind, setKind] = useState<CalendarActivityKind>(activity?.kind ?? 'manutenzione')
  const [title, setTitle] = useState(activity?.title ?? '')
  const [roomNumber, setRoomNumber] = useState(activity?.room_number ?? '')
  const [area, setArea] = useState(activity?.area ?? '')
  const [date, setDate] = useState(initialDate)
  const [time, setTime] = useState(activity?.start_time?.slice(0, 5) ?? '')
  const [recurrence, setRecurrence] = useState<CalendarRecurrence>(activity?.recurrence ?? 'none')
  const [until, setUntil] = useState(activity?.recurrence_until ?? '')
  const [staffId, setStaffId] = useState(activity?.assigned_staff_id ?? '')
  const [note, setNote] = useState(activity?.note ?? '')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const pushUndo = useUndo()

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!title.trim() || !date) return
    if (recurrence !== 'none' && until && until < date) {
      setError('La data di fine deve essere uguale o successiva alla prima data.')
      return
    }
    setSubmitting(true)
    setError(null)
    const input: CalendarActivityInput = {
      kind,
      title: title.trim(),
      room_number: roomNumber.trim() || null,
      area: area.trim() || null,
      scheduled_date: date,
      start_time: time || null,
      recurrence,
      recurrence_until: recurrence !== 'none' && until ? until : null,
      assigned_staff_id: staffId || null,
      note: note.trim(),
    }
    try {
      if (activity) {
        // Correcting the date of a one-off that's already done keeps it done.
        const moved = activity.recurrence === 'none' && recurrence === 'none' && date !== activity.scheduled_date
          && activity.completed_dates.includes(activity.scheduled_date)
        await updateCalendarActivity(supabase, activity.id, moved ? { ...input, completed_dates: [date] } : input)
        const { kind: k, title: t, room_number, area: a, scheduled_date, start_time, recurrence: r, recurrence_until, assigned_staff_id, note: n } = activity
        const before = { kind: k, title: t, room_number, area: a, scheduled_date, start_time, recurrence: r, recurrence_until, assigned_staff_id, note: n }
        pushUndo({
          message: `"${input.title}" modificata.`,
          undo: async () => {
            await updateCalendarActivity(supabase, activity.id, moved ? { ...before, completed_dates: activity.completed_dates } : before)
            await reload()
          },
        })
      } else {
        const created = await createCalendarActivity(supabase, propertyId, input)
        pushUndo({
          message: `"${created.title}" pianificata.`,
          undo: async () => {
            await deleteCalendarActivity(supabase, created.id)
            await reload()
          },
        })
      }
      await reload()
      onSaved()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Impossibile salvare l’attività.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Modal open dismissible={false} title={activity ? 'Modifica attività' : 'Nuova attività'} onClose={onClose} footer={(
      <>
        <Button variant="secondary" onClick={onClose}>Annulla</Button>
        <Button variant="primary" type="submit" form="hk-calendar-form" disabled={submitting || !title.trim() || !date}>{activity ? 'Salva' : 'Crea attività'}</Button>
      </>
    )}>
      <form className="modal-form" id="hk-calendar-form" onSubmit={submit}>
        {error ? <div className="shell-alert error" role="alert">{error}</div> : null}
        {activity && activity.recurrence !== 'none' ? <p style={{ margin: 0, fontSize: 13, color: 'var(--muted)' }}>Le modifiche valgono per tutte le ripetizioni.</p> : null}
        <label className="form-field"><span>Titolo</span><input required maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="es. Pulizia filtri climatizzatori" /></label>
        <label className="form-field"><span>Tipo</span>
          <Select id="hk-calendar-kind" name="kind" value={kind} onChange={(v) => setKind(v as CalendarActivityKind)}>
            {KINDS.map((k) => <option key={k} value={k}>{CALENDAR_KIND_LABELS[k]}</option>)}
          </Select>
        </label>
        <div className="dining-field-grid">
          <div className="form-field"><span>{recurrence === 'none' ? 'Data' : 'Prima data'}</span><DatePicker value={date} onChange={setDate} ariaLabel="Data" /></div>
          <div className="form-field"><span>Orario (opzionale)</span>
            <div className="hk-cal-optional">
              <TimePicker value={time} onChange={setTime} ariaLabel="Orario" />
              {time ? <IconButton tone="neutral" label="Togli orario" icon={X} onClick={() => setTime('')} /> : null}
            </div>
          </div>
          <label className="form-field"><span>Ripetizione</span>
            <Select id="hk-calendar-recurrence" name="recurrence" value={recurrence} onChange={(v) => setRecurrence(v as CalendarRecurrence)}>
              {(Object.keys(CALENDAR_RECURRENCE_LABELS) as CalendarRecurrence[]).map((r) => <option key={r} value={r}>{CALENDAR_RECURRENCE_LABELS[r]}</option>)}
            </Select>
          </label>
          {recurrence !== 'none' ? (
            <div className="form-field"><span>Fino al (opzionale)</span>
              <div className="hk-cal-optional">
                <DatePicker value={until} onChange={setUntil} ariaLabel="Fine ripetizione" />
                {until ? <IconButton tone="neutral" label="Togli data di fine" icon={X} onClick={() => setUntil('')} /> : null}
              </div>
            </div>
          ) : <div />}
          <label className="form-field"><span>Camera</span><input maxLength={20} value={roomNumber} onChange={(e) => { setRoomNumber(e.target.value); if (e.target.value) setArea('') }} placeholder="es. 204" /></label>
          <label className="form-field"><span>Area</span><input maxLength={80} value={area} onChange={(e) => { setArea(e.target.value); if (e.target.value) setRoomNumber('') }} placeholder="es. Hall" /></label>
        </div>
        <p style={{ margin: 0, fontSize: 12, color: 'var(--muted)' }}>Senza camera né area, l’attività riguarda tutta la struttura.</p>
        <label className="form-field"><span>Assegnata a</span>
          <Select id="hk-calendar-assignee" name="assignee" value={staffId} onChange={setStaffId}>
            <option value="">— Nessuno —</option>
            {roster.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </Select>
        </label>
        <label className="form-field"><span>Note</span><textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} rows={3} /></label>
      </form>
    </Modal>
  )
}
