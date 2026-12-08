import { useEffect, useState } from 'react'
import { Button, DatePicker, TimePicker, useUndo } from '@homisuite/ui'
import { Pencil, Trash2 } from 'lucide-react'
import { Select } from '../../components/Select'
import { useConfirm } from '../../components/ConfirmDialog'
import { supabase } from '../../core/client'
import { confirmExperienceReservation, deleteReservation, restoreReservation, setReservationStatusDirect, updateReservationFields } from './api'
import type { Experience, ExperienceConfirmationStatus, ExperienceReservationRequest } from './types'
import { EXPERIENCE_CONFIRMATION_STATUS_LABELS } from './types'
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
      footer={canManage ? (
        <>
          <Button variant="danger" className="push-left" onClick={() => void onDelete()}><Trash2 size={14} /> Elimina</Button>
          <Button variant="secondary" onClick={onClose}>Chiudi</Button>
        </>
      ) : (
        <Button variant="secondary" onClick={onClose}>Chiudi</Button>
      )}
    >
      {error ? <p className="form-error" role="alert">{error}</p> : null}

      <div className="dining-field-grid" style={{ marginBottom: 14 }}>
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
        <div className="form-field"><span>Origine</span><span>{reservation.source === 'guest' ? 'Richiesta ospite' : 'Inserita dallo staff'}</span></div>
      </div>

      {canManage && reservation.confirmation_status === 'pending' ? (
        <div className="dining-field-grid" style={{ marginBottom: 14 }}>
          <label className="form-field span2"><span>Nota (facoltativa)</span>
            <textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="es. tavolo riservato, orario confermato alle 10:30…" />
          </label>
          <div className="form-field span2" style={{ display: 'flex', gap: 8 }}>
            <Button variant="secondary" disabled={statusSaving} onClick={() => void setStatus('declined')}>Rifiuta</Button>
            <Button variant="primary" disabled={statusSaving} onClick={() => void setStatus('confirmed')}>Conferma</Button>
          </div>
        </div>
      ) : reservation.confirmation_note ? (
        <p className="dining-visibility-note" style={{ marginBottom: 14 }}>Nota: {reservation.confirmation_note}</p>
      ) : null}

      <div className="section-heading split" style={{ marginBottom: 8 }}>
        <h3 style={{ margin: 0, fontSize: 14 }}>Dettagli</h3>
        {canManage && !editing ? <button type="button" className="dining-activity-btn" onClick={() => setEditing(true)} aria-label="Modifica dettagli"><Pencil size={14} /></button> : null}
      </div>

      {editing ? (
        <>
          <div className="dining-field-grid">
            <label className="form-field"><span>Nome ospite</span><input value={editGuestName} onChange={(e) => setEditGuestName(e.target.value)} /></label>
            <label className="form-field"><span>Camera</span><input value={editRoomNumber} onChange={(e) => setEditRoomNumber(e.target.value)} /></label>
            <label className="form-field"><span>Data</span><DatePicker value={editDate} onChange={setEditDate} ariaLabel="Data prenotazione" /></label>
            <label className="form-field"><span>Ora</span><TimePicker value={editTime} onChange={setEditTime} ariaLabel="Ora prenotazione" /></label>
            <label className="form-field"><span>Numero persone</span><input type="number" min={1} value={editPartySize} onChange={(e) => setEditPartySize(e.target.value)} /></label>
            <label className="form-field"><span>N. prenotazione</span><input value={editBookingReference} onChange={(e) => setEditBookingReference(e.target.value)} /></label>
            <label className="form-field span2"><span>Richieste particolari</span><textarea rows={2} value={editSpecialRequests} onChange={(e) => setEditSpecialRequests(e.target.value)} /></label>
          </div>
          <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
            <Button variant="secondary" onClick={() => setEditing(false)}>Annulla</Button>
            <Button variant="primary" onClick={() => void saveEdits()} disabled={saving}>{saving ? 'Salvataggio…' : 'Salva modifiche'}</Button>
          </div>
        </>
      ) : (
        <div className="dining-field-grid">
          <div className="form-field"><span>Camera</span><span>{reservation.room_number ?? '—'}</span></div>
          <div className="form-field"><span>Numero persone</span><span>{reservation.party_size}</span></div>
          <div className="form-field"><span>N. prenotazione</span><span>{reservation.booking_reference ?? '—'}</span></div>
          <div className="form-field span2"><span>Richieste particolari</span><span>{reservation.special_requests ?? '—'}</span></div>
        </div>
      )}

      <label className="form-field" style={{ marginTop: 14 }}>
        <span>Note interne</span>
        <textarea
          rows={2}
          value={editStaffNotes}
          onChange={(e) => setEditStaffNotes(e.target.value)}
          onBlur={() => void saveStaffNotes()}
          disabled={!canManage}
        />
      </label>

      {confirmDialog}
    </SlideOver>
  )
}
