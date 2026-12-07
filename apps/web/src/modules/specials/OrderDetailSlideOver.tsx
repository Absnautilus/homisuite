import { useEffect, useState } from 'react'
import { Button, useUndo } from '@homisuite/ui'
import { Pencil, Trash2 } from 'lucide-react'
import { useConfirm } from '../../components/ConfirmDialog'
import { DateField, TIME_OPTIONS } from '../../components/DateField'
import { Select } from '../../components/Select'
import { supabase } from '../../core/client'
import { cancelOrder, claimOrder, completeOrder, deleteOrder, restoreOrder, updateOrderFields } from './api'
import type { Special, SpecialOrder } from './types'
import { SPECIAL_ORDER_STATUS_LABELS, formatRequestedWhen } from './types'
import { readableSpecialsError } from './readableSpecialsError'
import { SlideOver } from '../dining/SlideOver'

interface OrderDetailSlideOverProps {
  order: SpecialOrder | null
  specials: Special[]
  canManage: boolean
  profileId: string | null
  onClose: () => void
  onChanged: () => Promise<void>
}

export function OrderDetailSlideOver({ order, specials, canManage, profileId, onClose, onChanged }: OrderDetailSlideOverProps) {
  const [acting, setActing] = useState<'claim' | 'complete' | 'cancel' | null>(null)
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

  // Every transition reloads the list via onChanged regardless of
  // outcome: a guard mismatch (someone else already acted) is only ever
  // resolved by showing the real current state, not by retrying.
  async function act(action: 'claim' | 'complete' | 'cancel') {
    if (!order) return
    setActing(action)
    setError(null)
    try {
      if (action === 'claim') await claimOrder(supabase, order.id, profileId)
      else if (action === 'complete') await completeOrder(supabase, order.id)
      else await cancelOrder(supabase, order.id)
      await onChanged()
      if (action !== 'claim') onClose()
    } catch (cause) {
      setError(readableSpecialsError(cause))
      await onChanged()
    } finally {
      setActing(null)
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
        <div className="form-field"><span>Stato</span><span className={`dining-pill status-${order.status}`}>{SPECIAL_ORDER_STATUS_LABELS[order.status]}</span></div>
        <div className="form-field"><span>Origine</span><span>{order.source === 'guest' ? 'Richiesta ospite' : 'Inserito dallo staff'}</span></div>
      </div>

      {canManage ? (
        <div className="form-field span2" style={{ display: 'flex', gap: 8, marginBottom: 14 }}>
          {order.status === 'requested' ? (
            <>
              <Button variant="secondary" disabled={acting !== null} onClick={() => void act('cancel')}>Annulla ordine</Button>
              <Button variant="primary" disabled={acting !== null} onClick={() => void act('claim')}>
                {acting === 'claim' ? 'Attendi…' : 'Prendi in carico'}
              </Button>
            </>
          ) : null}
          {order.status === 'in_progress' ? (
            <>
              <Button variant="secondary" disabled={acting !== null} onClick={() => void act('cancel')}>Annulla ordine</Button>
              <Button variant="primary" disabled={acting !== null} onClick={() => void act('complete')}>
                {acting === 'complete' ? 'Attendi…' : 'Segna come completato'}
              </Button>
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
            <label className="form-field"><span>Data richiesta</span><DateField id="order-edit-requested-date" value={editRequestedDate} onChange={setEditRequestedDate} /></label>
            <label className="form-field"><span>Orario richiesto</span>
              <Select id="order-edit-requested-time" name="requested_time" value={editRequestedTime} onChange={setEditRequestedTime}>
                <option value="">Appena possibile</option>
                {TIME_OPTIONS.map((time) => <option key={time} value={time}>{time}</option>)}
              </Select>
            </label>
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
