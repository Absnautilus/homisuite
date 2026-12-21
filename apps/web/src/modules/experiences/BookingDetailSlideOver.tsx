import { QuoteSummary } from '@homisuite/ui'
import { useEffect, useState } from 'react'
import { Button, DatePicker, TimePicker, useUndo } from '@homisuite/ui'
import { Boxes, CalendarDays, Clock, Hash, Pencil, Trash2 } from 'lucide-react'
import { Select } from '../../components/Select'
import { useConfirm } from '../../components/ConfirmDialog'
import { supabase } from '../../core/client'
import { confirmExperienceReservation, deleteReservation, restoreReservation, setReservationStatusDirect, updateReservationFields } from './api'
import type { AssignedDepartment, Experience, ExperienceConfirmationStatus, ExperienceReservationRequest } from './types'
import { ASSIGNED_DEPARTMENT_LABELS, EXPERIENCE_CONFIRMATION_STATUS_LABELS } from './types'
import { readableExperiencesError } from './readableExperiencesError'
import { SlideOver } from '../dining/SlideOver'

// Every status is reachable directly from the dropdown, same as Dining's
// own EDITABLE_STATUSES -- 'confirmed'/'declined' still always go through
// confirm_experience_reservation underneath (the only path that enforces
// max_participants atomically), 'pending'/'cancelled' through a plain
// guarded update (see setReservationStatusDirect's own header for why
// that's safe: neither one can over-book anything).
const EDITABLE_RESERVATION_STATUSES: ExperienceConfirmationStatus[] = ['pending', 'confirmed', 'declined', 'cancelled']

interface BookingDetailSlideOverProps {
  reservation: ExperienceReservationRequest | null
  experiences: Experience[]
  canManage: boolean
  onClose: () => void
  onChanged: () => Promise<void>
}

function formatDate(iso: string): string {
  return new Date(`${iso}T00:00:00`).toLocaleDateString('it-IT', { day: '2-digit', month: 'long' })
}

export function BookingDetailSlideOver({ reservation, experiences, canManage, onClose, onChanged }: BookingDetailSlideOverProps) {
  const [note, setNote] = useState('')
  const [statusSaving, setStatusSaving] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [editing, setEditing] = useState(false)
  const [editGuestName, setEditGuestName] = useState('')
  const [editRoomNumber, setEditRoomNumber] = useState('')
  const [editPartySize, setEditPartySize] = useState('')
  const [editDate, setEditDate] = useState('')
  const [editTime, setEditTime] = useState('')
  const [editBookingReference, setEditBookingReference] = useState('')
  const [editSpecialRequests, setEditSpecialRequests] = useState('')
  const [editStaffNotes, setEditStaffNotes] = useState('')
  const [confirmDialog, confirm] = useConfirm()
  const pushUndo = useUndo()

  const experienceName = experiences.find((e) => e.id === reservation?.experience_id)?.name ?? '—'

  useEffect(() => {
    setError(null)
    setNote(reservation?.confirmation_note ?? '')
    setEditing(false)
    setEditGuestName(reservation?.guest_name ?? '')
    setEditRoomNumber(reservation?.room_number ?? '')
    setEditPartySize(reservation ? String(reservation.party_size) : '')
    setEditDate(reservation?.reservation_date ?? '')
    setEditTime(reservation?.reservation_time?.slice(0, 5) ?? '')
    setEditBookingReference(reservation?.booking_reference ?? '')
    setEditSpecialRequests(reservation?.special_requests ?? '')
    setEditStaffNotes(reservation?.staff_notes ?? '')
  }, [reservation])

  // Same shape as Dining's own BookingDetailSlideOver.setStatus: any
  // status is reachable directly, cancelling asks for confirmation first
  // (no visible undo path elsewhere in this panel), and the panel stays
  // open afterward showing the updated badge rather than closing --
  // dropped the previous onClose() on confirm/decline to match.
  async function setStatus(status: ExperienceConfirmationStatus) {
    if (!reservation) return
    if (status === 'cancelled') {
      const ok = await confirm({
        title: 'Annullare questa prenotazione?',
        description: `${reservation.guest_name} · ${experienceName}, ${formatDate(reservation.reservation_date)} alle ${reservation.reservation_time.slice(0, 5)}.`,
        confirmLabel: 'Annulla prenotazione',
      })
      if (!ok) return
    }
    const previousStatus = reservation.confirmation_status
    setStatusSaving(true)
    setError(null)
    try {
      if (status === 'confirmed' || status === 'declined') {
        await confirmExperienceReservation(supabase, reservation.id, status, note.trim() || null)
      } else {
        await setReservationStatusDirect(supabase, reservation.id, status, previousStatus)
      }
      await onChanged()
      pushUndo({
        message: `Stato aggiornato a "${EXPERIENCE_CONFIRMATION_STATUS_LABELS[status]}".`,
        // Calls the raw setters directly, not setStatus itself -- undoing
        // a change away from 'cancelled' back to it shouldn't pop the
        // same confirm dialog a direct pick of 'cancelled' does.
        undo: async () => {
          if (previousStatus === 'confirmed' || previousStatus === 'declined') {
            await confirmExperienceReservation(supabase, reservation.id, previousStatus, note.trim() || null)
          } else {
            await setReservationStatusDirect(supabase, reservation.id, previousStatus, status)
          }
          await onChanged()
        },
      })
    } catch (cause) {
      setError(readableExperiencesError(cause))
    } finally {
      setStatusSaving(false)
    }
  }

  // Same immediate-save-on-pick shape as setStatus -- an operational
  // routing decision, not free text, so it doesn't belong behind the
  // "Salva nota" button below.
  async function setDepartment(department: AssignedDepartment | '') {
    if (!reservation) return
    const previous = reservation.assigned_department
    try {
      await updateReservationFields(supabase, reservation.id, { assigned_department: department || null })
      await onChanged()
      pushUndo({
        message: 'Reparto assegnato aggiornato.',
        undo: async () => {
          await updateReservationFields(supabase, reservation.id, { assigned_department: previous })
          await onChanged()
        },
      })
    } catch (cause) {
      setError(readableExperiencesError(cause))
    }
  }

  async function saveStaffNotes() {
    if (!reservation) return
    const trimmed = editStaffNotes.trim()
    if (trimmed === (reservation.staff_notes ?? '')) return
    try {
      await updateReservationFields(supabase, reservation.id, { staff_notes: trimmed || null })
      await onChanged()
    } catch (cause) {
      setError(readableExperiencesError(cause))
    }
  }

  async function saveEdits() {
    if (!reservation) return
    const partySize = Number(editPartySize)
    if (!editGuestName.trim() || !editDate || !editTime || !Number.isInteger(partySize) || partySize < 1) {
      setError('Controlla i dati inseriti: nome ospite, data, ora e numero persone sono obbligatori.')
      return
    }
    setSaving(true)
    setError(null)
    try {
      await updateReservationFields(supabase, reservation.id, {
        guest_name: editGuestName.trim(),
        room_number: editRoomNumber.trim() || null,
        party_size: partySize,
        reservation_date: editDate,
        reservation_time: editTime,
        booking_reference: editBookingReference.trim() || null,
        special_requests: editSpecialRequests.trim() || null,
      })
      pushUndo({ message: 'Prenotazione aggiornata', undo: async () => {
        const { guest_name, room_number, party_size, reservation_date, reservation_time, booking_reference, special_requests } = reservation
        await updateReservationFields(supabase, reservation.id, { guest_name, room_number, party_size, reservation_date, reservation_time, booking_reference, special_requests })
        await onChanged()
      } })
      setEditing(false)
      await onChanged()
    } catch (cause) {
      setError(readableExperiencesError(cause))
    } finally {
      setSaving(false)
    }
  }

  async function onDelete() {
    if (!reservation) return
    const confirmed = await confirm({
      title: 'Eliminare la prenotazione?',
      description: `${reservation.guest_name} · ${experienceName}, ${formatDate(reservation.reservation_date)} alle ${reservation.reservation_time.slice(0, 5)}.`,
      confirmLabel: 'Elimina',
    })
    if (!confirmed) return
    try {
      await deleteReservation(supabase, reservation.id)
      onClose()
      await onChanged()
      pushUndo({
        message: 'Prenotazione eliminata.',
        undo: async () => {
          await restoreReservation(supabase, reservation)
          await onChanged()
        },
      })
    } catch (cause) {
      setError(readableExperiencesError(cause))
    }
  }

  if (!reservation) return null

  return (
    <SlideOver
      open={Boolean(reservation)}
      onClose={onClose}
      title={reservation.guest_name}
      description={`${experienceName} · ${formatDate(reservation.reservation_date)} alle ${reservation.reservation_time.slice(0, 5)}`}
    >
      {error ? <p className="form-error" role="alert">{error}</p> : null}

      <div>
        <p className="detail-hero-name">{reservation.guest_name}</p>
        <p className="detail-hero-item">{experienceName}</p>
        <QuoteSummary quote={reservation.accepted_quote} />
        <div className="detail-hero-meta">
          <div className="m"><span className="m-icon"><Boxes size={14} /></span><span className="m-text"><span className="k">Camera</span><span className="v">{reservation.room_number ?? '—'}</span></span></div>
          <div className="m"><span className="m-icon"><Hash size={14} /></span><span className="m-text"><span className="k">Prenotazione</span><span className="v">{reservation.booking_reference ?? '—'}</span></span></div>
          <div className="m"><span className="m-icon"><CalendarDays size={14} /></span><span className="m-text"><span className="k">Data</span><span className="v">{formatDate(reservation.reservation_date)}</span></span></div>
          <div className="m"><span className="m-icon"><Clock size={14} /></span><span className="m-text"><span className="k">Ora</span><span className="v">{reservation.reservation_time.slice(0, 5)}</span></span></div>
        </div>
      </div>

      {canManage && reservation.confirmation_status === 'pending' ? (
        <div className="detail-card">
          <div className="detail-card-head"><span className="txt">Decisione</span></div>
          <label className="form-field"><span>Nota (facoltativa)</span>
            <textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="es. tavolo riservato, orario confermato alle 10:30…" />
          </label>
          <div style={{ display: 'flex', gap: 8, marginTop: 10, justifyContent: 'flex-end' }}>
            <Button variant="secondary" disabled={statusSaving} onClick={() => void setStatus('declined')}>Rifiuta</Button>
            <Button variant="primary" disabled={statusSaving} onClick={() => void setStatus('confirmed')}>Conferma</Button>
          </div>
        </div>
      ) : null}

      <div className="detail-card">
        <div className="detail-card-head">
          <span className="txt">Altri dettagli</span>
          {canManage && !editing ? <button type="button" className="dining-activity-btn" onClick={() => setEditing(true)} aria-label="Modifica dettagli"><Pencil size={14} /></button> : null}
        </div>
        {editing ? (
          <>
            <div className="dining-field-grid">
              <label className="form-field"><span>Nome ospite</span><input value={editGuestName} onChange={(e) => setEditGuestName(e.target.value)} /></label>
              <label className="form-field"><span>Camera</span><input value={editRoomNumber} onChange={(e) => setEditRoomNumber(e.target.value)} /></label>
              <label className="form-field"><span>Data</span><DatePicker value={editDate} onChange={setEditDate} ariaLabel="Data prenotazione" /></label>
              <label className="form-field"><span>Ora</span><TimePicker value={editTime} onChange={setEditTime} ariaLabel="Ora prenotazione" /></label>
              <label className="form-field"><span>Numero persone</span><input type="number" min={1} disabled={!!reservation.variant_id} value={editPartySize} onChange={(e) => setEditPartySize(e.target.value)} /></label>
              <label className="form-field"><span>N. prenotazione</span><input value={editBookingReference} onChange={(e) => setEditBookingReference(e.target.value)} /></label>
              <label className="form-field span2"><span>Richieste particolari</span><textarea rows={2} value={editSpecialRequests} onChange={(e) => setEditSpecialRequests(e.target.value)} /></label>
            </div>
            <div style={{ display: 'flex', gap: 8, marginTop: 10, justifyContent: 'flex-end' }}>
              <Button variant="secondary" onClick={() => setEditing(false)}>Annulla</Button>
              <Button variant="primary" onClick={() => void saveEdits()} disabled={saving}>{saving ? 'Salvataggio…' : 'Salva modifiche'}</Button>
            </div>
          </>
        ) : (
          <div className="dining-field-grid">
            <div className="form-field"><span>Origine</span><span>{reservation.source === 'guest' ? 'Richiesta ospite' : 'Inserita dallo staff'}</span></div>
            <div className="form-field span2"><span>Richieste particolari</span><span>{reservation.special_requests ?? '—'}</span></div>
            {reservation.confirmation_note ? <div className="form-field span2"><span>Nota decisione</span><span>{reservation.confirmation_note}</span></div> : null}
          </div>
        )}
      </div>

      <div className="detail-card">
        <div className="detail-card-head"><span className="txt">Note interne</span></div>
        <label className="form-field">
          <textarea rows={2} value={editStaffNotes} onChange={(e) => setEditStaffNotes(e.target.value)} disabled={!canManage} />
        </label>
        {canManage ? (
          <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 8 }}>
            <Button variant="secondary" size="sm" onClick={() => void saveStaffNotes()}>Salva nota</Button>
          </div>
        ) : null}
      </div>

      <div className="detail-card is-status">
        <div className="detail-card-head"><span className="txt">Stato e azioni</span></div>
        <div className="dining-field-grid" style={{ marginBottom: 12 }}>
          <div className="form-field">
            <span>Stato</span>
            {canManage ? (
              <Select
                id="reservation-status"
                name="status"
                value={reservation.confirmation_status}
                onChange={(value) => void setStatus(value as ExperienceConfirmationStatus)}
                disabled={statusSaving}
                triggerClassName={`dining-pill-select status-${reservation.confirmation_status}`}
              >
                {EDITABLE_RESERVATION_STATUSES.map((status) => (
                  <option key={status} value={status}>{EXPERIENCE_CONFIRMATION_STATUS_LABELS[status]}</option>
                ))}
              </Select>
            ) : (
              <span className={`dining-pill status-${reservation.confirmation_status}`}>{EXPERIENCE_CONFIRMATION_STATUS_LABELS[reservation.confirmation_status]}</span>
            )}
          </div>
          <div className="form-field">
            <span>Reparto assegnato</span>
            {canManage ? (
              <Select id="reservation-department" name="assigned_department" value={reservation.assigned_department ?? ''} onChange={(value) => void setDepartment(value as AssignedDepartment | '')}>
                <option value="">Da assegnare</option>
                {(Object.entries(ASSIGNED_DEPARTMENT_LABELS) as [AssignedDepartment, string][]).map(([value, label]) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </Select>
            ) : (
              <span>{reservation.assigned_department ? ASSIGNED_DEPARTMENT_LABELS[reservation.assigned_department] : 'Da assegnare'}</span>
            )}
          </div>
        </div>
        {canManage ? (
          <div className="detail-card-actions">
            <button type="button" className="detail-icon-btn danger" style={{ marginRight: 'auto' }} onClick={() => void onDelete()} aria-label="Elimina" title="Elimina"><Trash2 size={17} /></button>
          </div>
        ) : null}
      </div>

      {confirmDialog}
    </SlideOver>
  )
}
