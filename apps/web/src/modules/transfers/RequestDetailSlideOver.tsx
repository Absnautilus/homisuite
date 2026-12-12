import { useEffect, useState } from 'react'
import { Button, DatePicker, TimePicker, useUndo } from '@homisuite/ui'
import { Pencil, Trash2 } from 'lucide-react'
import { useConfirm } from '../../components/ConfirmDialog'
import { supabase } from '../../core/client'
import { deleteRequest, restoreRequest, updateRequestFields } from './api'
import { DIAL_CODES, joinPhone, splitPhone } from './dialCodes'
import { CountryFlag } from './CountryFlag'
import { Select } from '../../components/Select'
import type { TransferRequest } from './types'
import { TRANSFER_ARRIVAL_MODE_LABELS, TRANSFER_REQUEST_STATUS_LABELS } from './types'
import { readableTransfersError } from './readableTransfersError'
import { SlideOver } from '../dining/SlideOver'

interface RequestDetailSlideOverProps {
  request: TransferRequest | null
  canManage: boolean
  acting: boolean
  onAccept: (request: TransferRequest) => void
  onReject: (request: TransferRequest) => void
  onClose: () => void
  onChanged: () => Promise<void>
}

function formatDate(iso: string): string {
  return new Date(`${iso}T00:00:00`).toLocaleDateString('it-IT', { day: '2-digit', month: 'long' })
}

// Status here is NOT a free-form dropdown like Dining/Specials/Experiences:
// pending -> accepted spawns a real transfers row (accept_transfer_request),
// pending -> rejected is a one-way staff decision with a reason -- neither
// transition is meaningfully reversible by re-picking a value, so Accetta/
// Rifiuta stay the only controls, same as the table row's own buttons.
export function RequestDetailSlideOver({ request, canManage, acting, onAccept, onReject, onClose, onChanged }: RequestDetailSlideOverProps) {
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [editing, setEditing] = useState(false)
  const [editFirstName, setEditFirstName] = useState('')
  const [editLastName, setEditLastName] = useState('')
  const [editEmail, setEditEmail] = useState('')
  const [editPhoneDial, setEditPhoneDial] = useState('+39')
  const [editPhoneRest, setEditPhoneRest] = useState('')
  const [editRoomNumber, setEditRoomNumber] = useState('')
  const [editBookingNumber, setEditBookingNumber] = useState('')
  const [editPax, setEditPax] = useState('')
  const [editBags, setEditBags] = useState('')
  const [editDate, setEditDate] = useState('')
  const [editTime, setEditTime] = useState('')
  const [editFlightNumber, setEditFlightNumber] = useState('')
  const [editFlightOrigin, setEditFlightOrigin] = useState('')
  const [editNotes, setEditNotes] = useState('')
  const [confirmDialog, confirm] = useConfirm()
  const pushUndo = useUndo()

  useEffect(() => {
    setError(null)
    setEditing(false)
    setEditFirstName(request?.guest_first_name ?? '')
    setEditLastName(request?.guest_last_name ?? '')
    setEditEmail(request?.guest_email ?? '')
    const { dial, rest } = splitPhone(request?.guest_phone ?? null)
    setEditPhoneDial(dial)
    setEditPhoneRest(rest)
    setEditRoomNumber(request?.room_number ?? '')
    setEditBookingNumber(request?.booking_number ?? '')
    setEditPax(request ? String(request.pax) : '')
    setEditBags(request ? String(request.bags_standard) : '')
    setEditDate(request?.transfer_date ?? '')
    setEditTime(request?.transfer_time?.slice(0, 5) ?? '')
    setEditFlightNumber(request?.flight_or_train_number ?? '')
    setEditFlightOrigin(request?.flight_or_train_origin ?? '')
    setEditNotes(request?.notes ?? '')
  }, [request])

  async function saveEdits() {
    if (!request) return
    const pax = Number(editPax)
    const bags = Number(editBags)
    if (!editFirstName.trim() || !editLastName.trim() || !editDate || !editTime || !Number.isInteger(pax) || pax < 1) {
      setError('Controlla i dati inseriti: nome, cognome, data, ora e numero persone sono obbligatori.')
      return
    }
    setSaving(true)
    setError(null)
    try {
      await updateRequestFields(supabase, request.id, {
        guest_first_name: editFirstName.trim(),
        guest_last_name: editLastName.trim(),
        guest_email: editEmail.trim() || null,
        guest_phone: joinPhone(editPhoneDial, editPhoneRest),
        room_number: editRoomNumber.trim() || null,
        booking_number: editBookingNumber.trim() || null,
        pax,
        bags_standard: Number.isInteger(bags) && bags >= 0 ? bags : 0,
        transfer_date: editDate,
        transfer_time: editTime,
        flight_or_train_number: editFlightNumber.trim() || null,
        flight_or_train_origin: editFlightOrigin.trim() || null,
        notes: editNotes.trim() || null,
      })
      setEditing(false)
      await onChanged()
    } catch (cause) {
      setError(readableTransfersError(cause))
    } finally {
      setSaving(false)
    }
  }

  async function onDelete() {
    if (!request) return
    const confirmed = await confirm({
      title: 'Annullare questa richiesta?',
      description: `${request.guest_first_name} ${request.guest_last_name} · ${request.route_from} → ${request.route_to}, ${formatDate(request.transfer_date)} alle ${request.transfer_time.slice(0, 5)}.`,
      confirmLabel: 'Annulla richiesta',
    })
    if (!confirmed) return
    try {
      await deleteRequest(supabase, request.id)
      onClose()
      await onChanged()
      pushUndo({
        message: 'Richiesta annullata.',
        undo: async () => {
          await restoreRequest(supabase, request)
          await onChanged()
        },
      })
    } catch (cause) {
      setError(readableTransfersError(cause))
    }
  }

  if (!request) return null

  // Deleting an 'accepted' request would hit the transfers.request_id FK
  // (no ON DELETE clause) -- see deleteRequest's own header.
  const canEdit = canManage && request.status === 'pending'
  const canDelete = canManage && request.status !== 'accepted'

  return (
    <SlideOver
      open={Boolean(request)}
      onClose={onClose}
      title={`${request.guest_first_name} ${request.guest_last_name}`}
      description={`${request.route_from} → ${request.route_to} · ${formatDate(request.transfer_date)} alle ${request.transfer_time.slice(0, 5)}`}
      footer={canDelete ? (
        <>
          <Button variant="danger" className="push-left" onClick={() => void onDelete()}><Trash2 size={14} /> Annulla richiesta</Button>
          <Button variant="secondary" onClick={onClose}>Chiudi</Button>
        </>
      ) : (
        <Button variant="secondary" onClick={onClose}>Chiudi</Button>
      )}
    >
      {error ? <p className="form-error" role="alert">{error}</p> : null}

      <div className="dining-field-grid" style={{ marginBottom: 14 }}>
        <div className="form-field"><span>Stato</span><span className={`dining-pill status-${request.status}`}>{TRANSFER_REQUEST_STATUS_LABELS[request.status]}</span></div>
        <div className="form-field"><span>Origine</span><span>{request.source === 'guest' ? 'Richiesta ospite' : 'Inserita dallo staff'}</span></div>
      </div>

      {canManage && request.status === 'pending' ? (
        <div className="dining-field-grid" style={{ marginBottom: 14 }}>
          <div className="form-field span2" style={{ display: 'flex', gap: 8 }}>
            <Button variant="secondary" disabled={acting} onClick={() => onReject(request)}>Rifiuta</Button>
            <Button variant="primary" disabled={acting} onClick={() => onAccept(request)}>{acting ? 'Invio…' : 'Accetta'}</Button>
          </div>
        </div>
      ) : request.status === 'rejected' && request.rejection_reason ? (
        <p className="dining-visibility-note" style={{ marginBottom: 14 }}>Motivo rifiuto: {request.rejection_reason}</p>
      ) : request.status === 'accepted' ? (
        <p className="dining-visibility-note" style={{ marginBottom: 14 }}>Richiesta accettata: per modificarne i dettagli, apri il transfer confermato nella tab "Transfer".</p>
      ) : null}

      <div className="section-heading split" style={{ marginBottom: 8 }}>
        <h3 style={{ margin: 0, fontSize: 14 }}>Dettagli</h3>
        {canEdit && !editing ? <button type="button" className="dining-activity-btn" onClick={() => setEditing(true)} aria-label="Modifica dettagli"><Pencil size={14} /></button> : null}
      </div>

      {editing ? (
        <>
          <div className="dining-field-grid">
            <label className="form-field"><span>Nome ospite</span><input value={editFirstName} onChange={(e) => setEditFirstName(e.target.value)} /></label>
            <label className="form-field"><span>Cognome ospite</span><input value={editLastName} onChange={(e) => setEditLastName(e.target.value)} /></label>
            <label className="form-field"><span>Email</span><input type="email" value={editEmail} onChange={(e) => setEditEmail(e.target.value)} /></label>
            <div className="form-field span2">
              <span>Telefono</span>
              <div className="phone-dial-row">
                <Select id="edit-request-phone-dial" name="guest_phone_dial" value={editPhoneDial} onChange={setEditPhoneDial}>
                  {DIAL_CODES.map((d) => (
                    <option key={d.dial} value={d.dial}>
                      <CountryFlag iso2={d.iso2} title={d.name} /> {d.name} ({d.dial})
                    </option>
                  ))}
                </Select>
                <input value={editPhoneRest} onChange={(e) => setEditPhoneRest(e.target.value)} />
              </div>
            </div>
            <label className="form-field"><span>Camera</span><input value={editRoomNumber} onChange={(e) => setEditRoomNumber(e.target.value)} /></label>
            <label className="form-field"><span>N. prenotazione</span><input value={editBookingNumber} onChange={(e) => setEditBookingNumber(e.target.value)} /></label>
            <label className="form-field"><span>Data</span><DatePicker value={editDate} onChange={setEditDate} ariaLabel="Data transfer" /></label>
            <label className="form-field"><span>Ora</span><TimePicker value={editTime} onChange={setEditTime} ariaLabel="Ora transfer" /></label>
            <label className="form-field"><span>Persone</span><input type="number" min={1} value={editPax} onChange={(e) => setEditPax(e.target.value)} /></label>
            <label className="form-field"><span>Bagagli</span><input type="number" min={0} value={editBags} onChange={(e) => setEditBags(e.target.value)} /></label>
            <label className="form-field"><span>Numero volo / treno / crociera</span><input value={editFlightNumber} onChange={(e) => setEditFlightNumber(e.target.value)} /></label>
            <label className="form-field"><span>Origine</span><input value={editFlightOrigin} onChange={(e) => setEditFlightOrigin(e.target.value)} /></label>
            <label className="form-field span2"><span>Note</span><textarea rows={2} value={editNotes} onChange={(e) => setEditNotes(e.target.value)} /></label>
          </div>
          <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
            <Button variant="secondary" onClick={() => setEditing(false)}>Annulla</Button>
            <Button variant="primary" onClick={() => void saveEdits()} disabled={saving}>{saving ? 'Salvataggio…' : 'Salva modifiche'}</Button>
          </div>
        </>
      ) : (
        <div className="dining-field-grid">
          <div className="form-field"><span>Email</span><span>{request.guest_email ?? '—'}</span></div>
          <div className="form-field"><span>Telefono</span><span>{request.guest_phone ?? '—'}</span></div>
          <div className="form-field"><span>Camera</span><span>{request.room_number ?? '—'}</span></div>
          <div className="form-field"><span>N. prenotazione</span><span>{request.booking_number ?? '—'}</span></div>
          <div className="form-field"><span>Persone</span><span>{request.pax}</span></div>
          <div className="form-field"><span>Bagagli</span><span>{request.bags_standard}</span></div>
          {request.arrival_mode ? <div className="form-field"><span>Mezzo</span><span>{TRANSFER_ARRIVAL_MODE_LABELS[request.arrival_mode]}</span></div> : null}
          {request.flight_or_train_number ? (
            <div className="form-field"><span>Volo/treno</span><span>{request.flight_or_train_number}{request.flight_or_train_origin ? ` · ${request.flight_or_train_origin}` : ''}</span></div>
          ) : null}
          {request.estimated_arrival_time ? <div className="form-field"><span>Orario stimato</span><span>{request.estimated_arrival_time.slice(0, 5)}</span></div> : null}
          <div className="form-field span2"><span>Note</span><span>{request.notes ?? '—'}</span></div>
        </div>
      )}

      {confirmDialog}
    </SlideOver>
  )
}
