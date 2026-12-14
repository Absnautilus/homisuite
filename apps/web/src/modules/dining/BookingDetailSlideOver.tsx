import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { Button, DatePicker, TimePicker, useUndo } from '@homisuite/ui'
import { Boxes, CalendarDays, CheckCircle2, Clock, Pencil, Star, Trash2, Users, XCircle } from 'lucide-react'
import { Select } from '../../components/Select'
import { supabase } from '../../core/client'
import { useConfirm } from '../../components/ConfirmDialog'
import { deleteReservation, getFeedback, listAlternatives, listChangeLogForEntity, restoreReservation, setAlternatives, updateReservation } from './api'
import { RestaurantField } from './RestaurantField'
import type { AttendanceStatus, ChangeLogEntry, ConfirmationStatus, ReservationAlternative, ReservationFeedback, ReservationRequest, Restaurant } from './types'
import { ATTENDANCE_STATUS_LABELS, CONFIRMATION_STATUS_LABELS, resolveRestaurantInput, resolveRestaurantName } from './types'
import { readableDiningError } from './readableDiningError'
import { SlideOver } from './SlideOver'

interface BookingDetailSlideOverProps {
  reservation: ReservationRequest | null
  restaurants: Restaurant[]
  canManage: boolean
  onClose: () => void
  onChanged: () => Promise<void>
}

function formatDate(iso: string): string {
  return new Date(`${iso}T00:00:00`).toLocaleDateString('it-IT', { day: '2-digit', month: 'long' })
}

// The footer's quick-action buttons below only cover the guest-request
// workflow (new -> in_progress -> confirmed/unavailable); a manually-added
// booking starts at 'scheduled' ("Da prenotare") and had no button at all
// to move it forward from there. This dropdown covers every status
// directly, in any direction, as a general fallback alongside those
// buttons -- 'pending'/'declined' are left out as legacy-only values a
// person should never newly pick, not because they can't occur.
export const EDITABLE_STATUSES: ConfirmationStatus[] = ['new', 'scheduled', 'in_progress', 'unavailable', 'confirmed', 'cancelled']

export function BookingDetailSlideOver({ reservation, restaurants, canManage, onClose, onChanged }: BookingDetailSlideOverProps) {
  const [alternatives, setAlternativesState] = useState<ReservationAlternative[]>([])
  const [activity, setActivity] = useState<ChangeLogEntry[]>([])
  const [feedback, setFeedback] = useState<ReservationFeedback | null>(null)
  const [note, setNote] = useState('')
  const [addAltId, setAddAltId] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [editing, setEditing] = useState(false)
  const [editGuestName, setEditGuestName] = useState('')
  const [editRestaurantText, setEditRestaurantText] = useState('')
  const [editRoomNumber, setEditRoomNumber] = useState('')
  const [editPartySize, setEditPartySize] = useState('')
  const [editDate, setEditDate] = useState('')
  const [editTime, setEditTime] = useState('')
  const [editSpecialRequests, setEditSpecialRequests] = useState('')
  const [confirmDialog, confirm] = useConfirm()
  const pushUndo = useUndo()

  const restaurantName = (reservation: ReservationRequest) => resolveRestaurantName(reservation, restaurants)
  const alternativeRestaurantName = (id: string) => restaurants.find((r) => r.id === id)?.name ?? '—'

  // Same stale-response guard as RestaurantManagementSlideOver: a slow
  // fetch for a reservation the staff member already closed (opened
  // another one right after) must never land on top of the newer panel.
  const loadId = useRef(0)

  const load = useCallback(async () => {
    if (!reservation) return
    const thisLoad = ++loadId.current
    try {
      const [nextAlternatives, nextActivity, nextFeedback] = await Promise.all([
        listAlternatives(supabase, reservation.id),
        listChangeLogForEntity(supabase, reservation.id),
        getFeedback(supabase, reservation.id),
      ])
      if (thisLoad !== loadId.current) return
      setAlternativesState(nextAlternatives)
      setActivity(nextActivity)
      setFeedback(nextFeedback)
    } catch (cause) {
      if (thisLoad !== loadId.current) return
      setError(readableDiningError(cause))
    }
  }, [reservation])

  useEffect(() => {
    setError(null)
    setAddAltId('')
    setNote(reservation?.confirmation_note ?? '')
    setEditing(false)
    setEditGuestName(reservation?.guest_name ?? '')
    setEditRestaurantText(reservation ? (reservation.restaurant_id ? restaurantName(reservation) : reservation.custom_restaurant_name ?? '') : '')
    setEditRoomNumber(reservation?.room_number ?? '')
    setEditPartySize(reservation ? String(reservation.party_size) : '')
    setEditDate(reservation?.reservation_date ?? '')
    setEditTime(reservation?.reservation_time?.slice(0, 5) ?? '')
    setEditSpecialRequests(reservation?.special_requests ?? '')
    void load()
    // restaurantName is a plain closure over `restaurants`, recreated every
    // render -- depending on it would re-run this reset on every render
    // instead of only when the selected reservation changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reservation, load])

  async function setStatus(status: ConfirmationStatus) {
    if (!reservation) return
    // Cancelling drops the booking from the active schedule with no undo
    // visible anywhere in this panel -- worth one extra click to confirm,
    // the same guard every other destructive action in the console uses.
    if (status === 'cancelled') {
      const ok = await confirm({
        title: 'Annullare questa prenotazione?',
        description: `${reservation.guest_name} · ${restaurantName(reservation)}, ${formatDate(reservation.reservation_date)} alle ${reservation.reservation_time.slice(0, 5)}.`,
        confirmLabel: 'Annulla prenotazione',
      })
      if (!ok) return
    }
    const previousStatus = reservation.confirmation_status
    setSaving(true)
    setError(null)
    try {
      await updateReservation(supabase, reservation.id, { confirmation_status: status }, previousStatus)
      await onChanged()
      await load()
      pushUndo({
        message: `Stato aggiornato a "${CONFIRMATION_STATUS_LABELS[status]}".`,
        undo: async () => {
          await updateReservation(supabase, reservation.id, { confirmation_status: previousStatus }, status)
          await onChanged()
          await load()
        },
      })
    } catch (cause) {
      setError(readableDiningError(cause))
    } finally {
      setSaving(false)
    }
  }

  // Unlike setStatus('cancelled'), which keeps the row (just marked
  // annullata, still visible in "Tutte"), this removes it entirely -- for a
  // booking that should never have existed (a duplicate, a wrong import
  // row), not one the guest simply isn't coming to anymore.
  async function onDelete() {
    if (!reservation) return
    // The feedback (if any) can't come back on undo -- restoring it needs
    // an INSERT privilege only the service role has, not a staff session --
    // so say so upfront rather than silently losing it.
    const feedbackWarning = feedback ? ' Il feedback lasciato dall\'ospite andrà perso definitivamente.' : ''
    const ok = await confirm({
      title: 'Eliminare questa prenotazione?',
      description: `${reservation.guest_name} · ${restaurantName(reservation)}, ${formatDate(reservation.reservation_date)} alle ${reservation.reservation_time.slice(0, 5)}. Verrà rimossa definitivamente dall'elenco.${feedbackWarning}`,
      confirmLabel: 'Elimina',
    })
    if (!ok) return
    setSaving(true)
    setError(null)
    try {
      // Captured before deleting -- the delete cascades to this table too,
      // and undoing it needs to put it back, not just the reservation's
      // own row.
      const previousAlternatives = await listAlternatives(supabase, reservation.id)
      await deleteReservation(supabase, reservation.id)
      await onChanged()
      onClose()
      pushUndo({
        message: `Prenotazione di ${reservation.guest_name} eliminata.`,
        undo: async () => {
          await restoreReservation(supabase, reservation, previousAlternatives)
          await onChanged()
        },
      })
    } catch (cause) {
      setError(readableDiningError(cause))
    } finally {
      setSaving(false)
    }
  }

  // Clicking the already-selected option again clears it back to "Da
  // segnare" -- same undo-by-reclicking rule as apps/partner's own
  // equivalent control, so the two never read as two different features.
  async function setAttendance(status: AttendanceStatus) {
    if (!reservation) return
    const previousAttendance = reservation.attendance_status
    const nextAttendance = previousAttendance === status ? 'pending' : status
    setSaving(true)
    setError(null)
    try {
      await updateReservation(supabase, reservation.id, { attendance_status: nextAttendance })
      await onChanged()
      await load()
      pushUndo({
        message: `Presenza aggiornata a "${ATTENDANCE_STATUS_LABELS[nextAttendance]}".`,
        undo: async () => {
          await updateReservation(supabase, reservation.id, { attendance_status: previousAttendance })
          await onChanged()
          await load()
        },
      })
    } catch (cause) {
      setError(readableDiningError(cause))
    } finally {
      setSaving(false)
    }
  }

  async function saveEdit(event: FormEvent) {
    event.preventDefault()
    if (!reservation) return
    const previous = {
      guest_name: reservation.guest_name,
      restaurant_id: reservation.restaurant_id,
      custom_restaurant_name: reservation.custom_restaurant_name,
      room_number: reservation.room_number,
      party_size: reservation.party_size,
      reservation_date: reservation.reservation_date,
      reservation_time: reservation.reservation_time,
      special_requests: reservation.special_requests,
    }
    setSaving(true)
    setError(null)
    try {
      await updateReservation(supabase, reservation.id, {
        guest_name: editGuestName,
        ...resolveRestaurantInput(editRestaurantText, restaurants),
        room_number: editRoomNumber || null,
        party_size: Number(editPartySize),
        reservation_date: editDate,
        reservation_time: editTime,
        special_requests: editSpecialRequests || null,
      })
      await onChanged()
      await load()
      setEditing(false)
      pushUndo({
        message: 'Prenotazione modificata.',
        undo: async () => {
          await updateReservation(supabase, reservation.id, previous)
          await onChanged()
          await load()
        },
      })
    } catch (cause) {
      setError(readableDiningError(cause))
    } finally {
      setSaving(false)
    }
  }

  async function saveNote() {
    if (!reservation) return
    const previousNote = reservation.confirmation_note
    setSaving(true)
    setError(null)
    try {
      await updateReservation(supabase, reservation.id, { confirmation_note: note || null })
      await onChanged()
      pushUndo({
        message: 'Nota aggiornata.',
        undo: async () => {
          await updateReservation(supabase, reservation.id, { confirmation_note: previousNote })
          await onChanged()
        },
      })
    } catch (cause) {
      setError(readableDiningError(cause))
    } finally {
      setSaving(false)
    }
  }

  async function addAlternative() {
    if (!reservation || !addAltId) return
    const previousIds = alternatives.map((a) => a.restaurant_id)
    const nextIds = [...previousIds, addAltId]
    setAddAltId('')
    try {
      await setAlternatives(supabase, reservation.id, nextIds)
      await load()
      pushUndo({
        message: 'Alternativa aggiunta.',
        undo: async () => {
          await setAlternatives(supabase, reservation.id, previousIds)
          await load()
        },
      })
    } catch (cause) {
      setError(readableDiningError(cause))
    }
  }

  async function removeAlternative(restaurantId: string) {
    if (!reservation) return
    const previousIds = alternatives.map((a) => a.restaurant_id)
    const nextIds = previousIds.filter((id) => id !== restaurantId)
    try {
      await setAlternatives(supabase, reservation.id, nextIds)
      await load()
      pushUndo({
        message: 'Alternativa rimossa.',
        undo: async () => {
          await setAlternatives(supabase, reservation.id, previousIds)
          await load()
        },
      })
    } catch (cause) {
      setError(readableDiningError(cause))
    }
  }

  if (!reservation) return null

  const availableForAlt = restaurants.filter((r) => r.id !== reservation.restaurant_id && !alternatives.some((a) => a.restaurant_id === r.id))

  return (
    <>
    {confirmDialog}
    <SlideOver
      open={Boolean(reservation)}
      onClose={onClose}
      title={restaurantName(reservation)}
      description={`${formatDate(reservation.reservation_date)} · ${reservation.reservation_time.slice(0, 5)} · ${reservation.party_size} persone`}
    >
      {error ? <p className="form-error" role="alert">{error}</p> : null}

      <div>
        <p className="detail-hero-name">{reservation.guest_name}</p>
        <p className="detail-hero-item">{restaurantName(reservation)}</p>
        <div className="detail-hero-meta">
          <div className="m"><span className="m-icon"><Boxes size={14} /></span><span className="m-text"><span className="k">Camera</span><span className="v">{reservation.room_number ?? 'Ospite esterno'}</span></span></div>
          <div className="m"><span className="m-icon"><Users size={14} /></span><span className="m-text"><span className="k">Persone</span><span className="v">{reservation.party_size}</span></span></div>
          <div className="m"><span className="m-icon"><CalendarDays size={14} /></span><span className="m-text"><span className="k">Data</span><span className="v">{formatDate(reservation.reservation_date)}</span></span></div>
          <div className="m"><span className="m-icon"><Clock size={14} /></span><span className="m-text"><span className="k">Ora</span><span className="v">{reservation.reservation_time.slice(0, 5)}</span></span></div>
        </div>
      </div>

      <div className="detail-card">
        <div className="detail-card-head">
          <span className="txt">Altri dettagli</span>
          {canManage && !editing ? (
            <button type="button" className="dining-dp-edit-btn" aria-label="Modifica prenotazione" onClick={() => setEditing(true)}><Pencil size={14} /></button>
          ) : null}
        </div>
        {editing ? (
          <form className="modal-form" id="edit-reservation-form" onSubmit={saveEdit}>
            <label className="form-field"><span>Nome ospite</span><input value={editGuestName} onChange={(event) => setEditGuestName(event.target.value)} required minLength={1} maxLength={120} /></label>
            <label className="form-field"><span>Ristorante</span><RestaurantField id="edit-reservation-restaurant" value={editRestaurantText} onChange={setEditRestaurantText} restaurants={restaurants} /></label>
            <label className="form-field"><span>Camera</span><input value={editRoomNumber} onChange={(event) => setEditRoomNumber(event.target.value)} maxLength={20} /></label>
            <label className="form-field"><span>Data</span><DatePicker value={editDate} onChange={setEditDate} ariaLabel="Data prenotazione" /></label>
            <label className="form-field"><span>Ora</span><TimePicker value={editTime} onChange={setEditTime} ariaLabel="Ora prenotazione" /></label>
            <label className="form-field"><span>Numero persone</span><input type="number" min={1} max={50} value={editPartySize} onChange={(event) => setEditPartySize(event.target.value)} required /></label>
            <label className="form-field"><span>Richieste particolari</span><textarea rows={2} maxLength={500} spellCheck={false} value={editSpecialRequests} onChange={(event) => setEditSpecialRequests(event.target.value)} /></label>
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <Button variant="secondary" type="button" onClick={() => setEditing(false)} disabled={saving}>Annulla</Button>
              <Button variant="primary" type="submit" disabled={saving}>{saving ? 'Salvataggio…' : 'Salva'}</Button>
            </div>
          </form>
        ) : (
          <>
            {reservation.guest_preference_tags.length > 0 || reservation.special_requests ? (
              <div style={{ marginBottom: feedback ? 12 : 0 }}>
                <div className="dining-tag-row">
                  {reservation.guest_preference_tags.map((tag) => <span key={tag}>{tag}</span>)}
                </div>
                {reservation.special_requests ? <p style={{ margin: '8px 0 0', fontSize: 13 }}>{reservation.special_requests}</p> : null}
              </div>
            ) : null}
            {feedback ? (
              <div>
                <div className="dining-feedback-stars" aria-label={`${feedback.rating} su 5`}>
                  {[1, 2, 3, 4, 5].map((n) => (
                    <Star key={n} size={15} className={n <= feedback.rating ? 'dining-feedback-star is-filled' : 'dining-feedback-star'} />
                  ))}
                </div>
                {feedback.comment ? <p style={{ margin: '8px 0 0', fontSize: 13 }}>{feedback.comment}</p> : null}
              </div>
            ) : null}
            {reservation.guest_preference_tags.length === 0 && !reservation.special_requests && !feedback ? (
              <p className="muted" style={{ fontSize: 12.5, margin: 0 }}>Nessun'altra informazione.</p>
            ) : null}
          </>
        )}
      </div>

      {reservation.confirmation_status === 'confirmed' ? (
        <div className="detail-card">
          <div className="detail-card-head"><span className="txt">Presenza</span></div>
          {canManage ? (
            <div className="dining-attendance-actions">
              <Button variant="chip" size="sm" pressed={reservation.attendance_status === 'arrived'} disabled={saving} onClick={() => void setAttendance('arrived')}>
                <CheckCircle2 size={14} /> Arrivato
              </Button>
              <Button variant="chip" size="sm" pressed={reservation.attendance_status === 'no_show'} disabled={saving} onClick={() => void setAttendance('no_show')}>
                <XCircle size={14} /> Non presentato
              </Button>
            </div>
          ) : (
            <span className="muted" style={{ fontSize: 13 }}>{ATTENDANCE_STATUS_LABELS[reservation.attendance_status]}</span>
          )}
        </div>
      ) : null}

      <div className="detail-card">
        <div className="detail-card-head"><span className="txt">Alternative autorizzate</span></div>
        {alternatives.length > 0 ? (
          <ol className="dining-alt-list">
            {alternatives.map((alt) => (
              <li key={alt.id}>
                <span style={{ flex: 1 }}>{alternativeRestaurantName(alt.restaurant_id)}</span>
                {canManage ? <button type="button" className="icon-button" aria-label="Rimuovi" onClick={() => void removeAlternative(alt.restaurant_id)}><Trash2 size={13} /></button> : null}
              </li>
            ))}
          </ol>
        ) : <p className="muted" style={{ fontSize: 12.5, margin: 0 }}>Nessuna alternativa autorizzata dall'ospite.</p>}
        {canManage && availableForAlt.length > 0 ? (
          <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
            <Select id="add-alternative" name="add-alternative" value={addAltId} onChange={setAddAltId}>
              <option value="">Aggiungi ristorante…</option>
              {availableForAlt.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </Select>
            <Button variant="secondary" onClick={() => void addAlternative()} disabled={!addAltId}>Aggiungi</Button>
          </div>
        ) : null}
      </div>

      {canManage ? (
        <div className="detail-card">
          <div className="detail-card-head"><span className="txt">Nota di conferma</span></div>
          <label className="form-field">
            <textarea rows={2} maxLength={500} value={note} onChange={(event) => setNote(event.target.value)} placeholder="es. confermato per le 20:30, tavolo vicino alla finestra" />
          </label>
          <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 8 }}>
            <Button variant="secondary" size="sm" onClick={() => void saveNote()}>Salva nota</Button>
          </div>
        </div>
      ) : null}

      <div className="detail-card">
        <div className="detail-card-head"><span className="txt">Attività</span></div>
        {activity.length > 0 ? (
          <ul className="dining-activity-list">
            {activity.map((entry) => (
              <li key={entry.id}>
                <time>{new Date(entry.created_at).toLocaleString('it-IT', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</time>
                {/* summary already names who did it ("... da Mario Rossi" /
                    "... da ospite") -- entry.actor_name here would just
                    repeat it. */}
                <span>{entry.summary}</span>
              </li>
            ))}
          </ul>
        ) : <p className="muted" style={{ fontSize: 12.5, margin: 0 }}>Nessuna attività registrata.</p>}
      </div>

      <div className="detail-card is-status">
        <div className="detail-card-head"><span className="txt">Stato e azioni</span></div>
        <div style={{ marginBottom: 12 }}>
          {canManage ? (
            <Select
              id="reservation-status"
              name="status"
              value={reservation.confirmation_status}
              onChange={(value) => void setStatus(value as ConfirmationStatus)}
              disabled={saving}
              triggerClassName={`dining-pill-select status-${reservation.confirmation_status}`}
            >
              {(EDITABLE_STATUSES.includes(reservation.confirmation_status) ? EDITABLE_STATUSES : [reservation.confirmation_status, ...EDITABLE_STATUSES]).map((status) => (
                <option key={status} value={status}>{CONFIRMATION_STATUS_LABELS[status]}</option>
              ))}
            </Select>
          ) : (
            <span className={`dining-pill status-${reservation.confirmation_status}`}>{CONFIRMATION_STATUS_LABELS[reservation.confirmation_status]}</span>
          )}
        </div>
        {canManage ? (
          <div className="detail-card-actions" style={{ flexWrap: 'wrap' }}>
            <button type="button" className="detail-icon-btn danger" style={{ marginRight: 'auto' }} onClick={() => void onDelete()} disabled={saving} aria-label="Elimina" title="Elimina"><Trash2 size={17} /></button>
            {(reservation.confirmation_status === 'new' || reservation.confirmation_status === 'pending') && (
              <Button variant="primary" onClick={() => void setStatus('in_progress')} disabled={saving}>Prendi in carico</Button>
            )}
            {(reservation.confirmation_status === 'in_progress' || reservation.confirmation_status === 'scheduled') && (
              <>
                <Button variant="danger" onClick={() => void setStatus('unavailable')} disabled={saving}>Non disponibile</Button>
                <Button variant="primary" onClick={() => void setStatus('confirmed')} disabled={saving}>Segna come confermata</Button>
              </>
            )}
            {reservation.confirmation_status === 'unavailable' && (
              <Button variant="secondary" onClick={() => void setStatus('in_progress')} disabled={saving}>Riprova stesso orario</Button>
            )}
            {reservation.confirmation_status !== 'cancelled' && reservation.confirmation_status !== 'confirmed' && (
              <Button variant="secondary" onClick={() => void setStatus('cancelled')} disabled={saving}>Annulla</Button>
            )}
            {reservation.confirmation_status === 'confirmed' && (
              <Button variant="secondary" onClick={() => void setStatus('cancelled')} disabled={saving}>Annulla prenotazione</Button>
            )}
          </div>
        ) : null}
      </div>
    </SlideOver>
    </>
  )
}
