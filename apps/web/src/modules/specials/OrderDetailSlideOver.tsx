import { useEffect, useState } from 'react'
import { Button, DatePicker, TimePicker, useUndo } from '@homisuite/ui'
import { Pencil, Trash2 } from 'lucide-react'
import { Select } from '../../components/Select'
import { useConfirm } from '../../components/ConfirmDialog'
import { supabase } from '../../core/client'
import { deleteOrder, restoreOrder, setOrderStatus, updateOrderFields } from './api'
import type { Special, SpecialOrder, SpecialOrderStatus } from './types'
import { SPECIAL_ORDER_STATUS_LABELS, formatRequestedWhen } from './types'
import { readableSpecialsError } from './readableSpecialsError'
import { SlideOver } from '../dining/SlideOver'

// Every status is reachable directly, same as Dining's own
// EDITABLE_STATUSES -- Specials has no legacy-only values to exclude.
const EDITABLE_ORDER_STATUSES: SpecialOrderStatus[] = ['requested', 'in_progress', 'completed', 'cancelled']

interface OrderDetailSlideOverProps {
  order: SpecialOrder | null
  specials: Special[]
  canManage: boolean
  profileId: string | null
  onClose: () => void
  onChanged: () => Promise<void>
}

export function OrderDetailSlideOver({ order, specials, canManage, profileId, onClose, onChanged }: OrderDetailSlideOverProps) {
  const [statusSaving, setStatusSaving] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [editing, setEditing] = useState(false)
  const [editGuestName, setEditGuestName] = useState('')
  const [editRoomNumber, setEditRoomNumber] = useState('')
  const [editBookingNumber, setEditBookingNumber] = useState('')
  const [editQuantity, setEditQuantity] = useState('')
  const [editNote, setEditNote] = useState('')
  const [editRequestedDate, setEditRequestedDate] = useState('')
  const [editRequestedTime, setEditRequestedTime] = useState('')
  const [editStaffNotes, setEditStaffNotes] = useState('')
  const [confirmDialog, confirm] = useConfirm()
  const pushUndo = useUndo()

  const specialName = specials.find((s) => s.id === order?.special_id)?.name ?? '—'

  useEffect(() => {
    setError(null)
    setEditing(false)
    setEditGuestName(order?.guest_name ?? '')
    setEditRoomNumber(order?.room_number ?? '')
    setEditBookingNumber(order?.booking_number ?? '')
    setEditQuantity(order?.quantity != null ? String(order.quantity) : '')
    setEditNote(order?.note ?? '')
    setEditRequestedDate(order?.requested_date ?? '')
    setEditRequestedTime(order?.requested_time?.slice(0, 5) ?? '')
    setEditStaffNotes(order?.staff_notes ?? '')
  }, [order])

  // Same shape as Dining's own BookingDetailSlideOver.setStatus: any
  // status is reachable directly (the dropdown below), cancelling asks
  // for confirmation first since it has no visible undo path elsewhere in
  // this panel, and every change pushes an undo action back to the
  // previous status -- the panel stays open afterward, showing the
  // updated badge, rather than closing.
  async function setStatus(status: SpecialOrderStatus) {
    if (!order) return
    if (status === 'cancelled') {
      const ok = await confirm({
        title: 'Annullare questo ordine?',
        description: `${order.guest_name} · ${specialName}.`,
        confirmLabel: 'Annulla ordine',
      })
      if (!ok) return
    }
    const previousStatus = order.status
    setStatusSaving(true)
    setError(null)
    try {
      await setOrderStatus(supabase, order.id, status, previousStatus, profileId)
      await onChanged()
      pushUndo({
        message: `Stato aggiornato a "${SPECIAL_ORDER_STATUS_LABELS[status]}".`,
        undo: async () => {
          await setOrderStatus(supabase, order.id, previousStatus, status, profileId)
          await onChanged()
        },
      })
    } catch (cause) {
      setError(readableSpecialsError(cause))
      await onChanged()
    } finally {
      setStatusSaving(false)
    }
  }

  async function saveStaffNotes() {
    if (!order) return
    const trimmed = editStaffNotes.trim()
    if (trimmed === (order.staff_notes ?? '')) return
    try {
      await updateOrderFields(supabase, order.id, { staff_notes: trimmed || null })
      await onChanged()
    } catch (cause) {
      setError(readableSpecialsError(cause))
    }
  }

  async function saveEdits() {
    if (!order) return
    if (!editGuestName.trim()) {
      setError('Il nome ospite è obbligatorio.')
      return
    }
    setSaving(true)
    setError(null)
    try {
      await updateOrderFields(supabase, order.id, {
        guest_name: editGuestName.trim(),
        room_number: editRoomNumber.trim() || null,
        booking_number: editBookingNumber.trim() || null,
        quantity: editQuantity ? Number(editQuantity) : null,
        note: editNote.trim() || null,
        requested_date: editRequestedDate || null,
        requested_time: editRequestedTime || null,
      })
      setEditing(false)
      await onChanged()
    } catch (cause) {
      setError(readableSpecialsError(cause))
    } finally {
      setSaving(false)
    }
  }

  async function onDelete() {
    if (!order) return
    const confirmed = await confirm({
      title: 'Eliminare l’ordine?',
      description: `${order.guest_name} · ${specialName}.`,
      confirmLabel: 'Elimina',
    })
    if (!confirmed) return
    try {
      await deleteOrder(supabase, order.id)
      onClose()
      await onChanged()
      pushUndo({
        message: 'Ordine eliminato.',
        undo: async () => {
          await restoreOrder(supabase, order)
          await onChanged()
        },
      })
    } catch (cause) {
      setError(readableSpecialsError(cause))
    }
  }

  if (!order) return null

  return (
    <SlideOver
      open={Boolean(order)}
      onClose={onClose}
      title={order.guest_name}
      description={specialName}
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
              id="order-status"
              name="status"
              value={order.status}
              onChange={(value) => void setStatus(value as SpecialOrderStatus)}
              disabled={statusSaving}
              triggerClassName={`dining-pill-select status-${order.status}`}
            >
              {EDITABLE_ORDER_STATUSES.map((status) => (
                <option key={status} value={status}>{SPECIAL_ORDER_STATUS_LABELS[status]}</option>
              ))}
            </Select>
          ) : (
            <span className={`dining-pill status-${order.status}`}>{SPECIAL_ORDER_STATUS_LABELS[order.status]}</span>
          )}
        </div>
        <div className="form-field"><span>Origine</span><span>{order.source === 'guest' ? 'Richiesta ospite' : 'Inserito dallo staff'}</span></div>
      </div>

      {canManage ? (
        <div className="form-field span2" style={{ display: 'flex', gap: 8, marginBottom: 14 }}>
          {order.status === 'requested' ? (
            <>
              <Button variant="secondary" disabled={statusSaving} onClick={() => void setStatus('cancelled')}>Annulla ordine</Button>
              <Button variant="primary" disabled={statusSaving} onClick={() => void setStatus('in_progress')}>Prendi in carico</Button>
            </>
          ) : null}
          {order.status === 'in_progress' ? (
            <>
              <Button variant="secondary" disabled={statusSaving} onClick={() => void setStatus('cancelled')}>Annulla ordine</Button>
              <Button variant="primary" disabled={statusSaving} onClick={() => void setStatus('completed')}>Segna come completato</Button>
            </>
          ) : null}
        </div>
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
            <label className="form-field"><span>Prenotazione</span><input value={editBookingNumber} onChange={(e) => setEditBookingNumber(e.target.value)} /></label>
            <label className="form-field"><span>Quantità</span><input type="number" min={1} value={editQuantity} onChange={(e) => setEditQuantity(e.target.value)} /></label>
            <label className="form-field"><span>Data richiesta</span><DatePicker id="order-edit-requested-date" value={editRequestedDate} onChange={setEditRequestedDate} ariaLabel="Data richiesta" /></label>
            <label className="form-field"><span>Orario richiesto</span><TimePicker id="order-edit-requested-time" value={editRequestedTime} onChange={setEditRequestedTime} ariaLabel="Orario richiesto" /></label>
            <label className="form-field span2"><span>Note</span><textarea rows={2} value={editNote} onChange={(e) => setEditNote(e.target.value)} /></label>
          </div>
          <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
            <Button variant="secondary" onClick={() => setEditing(false)}>Annulla</Button>
            <Button variant="primary" onClick={() => void saveEdits()} disabled={saving}>{saving ? 'Salvataggio…' : 'Salva modifiche'}</Button>
          </div>
        </>
      ) : (
        <div className="dining-field-grid">
          <div className="form-field"><span>Camera</span><span>{order.room_number ?? '—'}</span></div>
          <div className="form-field"><span>Prenotazione</span><span>{order.booking_number ?? '—'}</span></div>
          <div className="form-field"><span>Quantità</span><span>{order.quantity ?? '—'}</span></div>
          <div className="form-field"><span>Richiesto per</span><span>{order.requested_date ? formatRequestedWhen(order.requested_date, order.requested_time) : 'Appena possibile'}</span></div>
          <div className="form-field span2"><span>Note</span><span>{order.note ?? '—'}</span></div>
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
