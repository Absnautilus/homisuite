import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { Button, Modal, useUndo } from '@homisuite/ui'
import { Pencil, Search } from 'lucide-react'
import { Select } from '../../components/Select'
import { supabase } from '../../core/client'
import { estimateCommission, listGenericTermsByTaxiCompany, listTransfers, subscribeToTransfers, updateTransferFields, type GenericCommissionTerms, type TransferRow } from './api'
import { TRANSFER_STATUS_LABELS } from './types'
import { readableTransfersError } from './readableTransfersError'

interface TransfersTabProps {
  hotelId: string
  canManage: boolean
}

export function TransfersTab({ hotelId, canManage }: TransfersTabProps) {
  const [transfers, setTransfers] = useState<TransferRow[]>([])
  const [genericTerms, setGenericTerms] = useState<Map<string, GenericCommissionTerms>>(new Map())
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [editing, setEditing] = useState<TransferRow | null>(null)

  const load = useCallback(async () => {
    try {
      setError(null)
      const nextTransfers = await listTransfers(supabase, hotelId)
      setTransfers(nextTransfers)
      const taxiCompanyIds = nextTransfers.map((t) => t.taxi_company_id).filter((id): id is string => Boolean(id))
      setGenericTerms(await listGenericTermsByTaxiCompany(supabase, hotelId, taxiCompanyIds))
    } catch (cause) {
      setError(readableTransfersError(cause))
    } finally {
      setLoading(false)
    }
  }, [hotelId])

  useEffect(() => { void load() }, [load])

  useEffect(() => {
    return subscribeToTransfers(supabase, hotelId, () => void load())
  }, [hotelId, load])

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase()
    return transfers.filter((t) => {
      if (statusFilter && t.status !== statusFilter) return false
      if (q) {
        const haystack = [t.guest_first_name, t.guest_last_name, t.room_number ?? '', t.booking_number ?? '', t.route_from, t.route_to, t.driver?.name ?? '', t.taxi_company_name ?? ''].join(' ').toLowerCase()
        if (!haystack.includes(q)) return false
      }
      return true
    })
  }, [transfers, search, statusFilter])

  return (
    <>
      <div className="section-heading" style={{ marginBottom: 14 }}>
        <h2>Transfer</h2>
        <p>Tutti i transfer confermati, dalla conferma del taxi fino al completamento della corsa.</p>
      </div>
      {error ? <div className="shell-alert error" role="alert">{error}</div> : null}
      <section className="shell-card">
        <div className="dining-grid-toolbar">
          <div className="dining-search-box">
            <Search size={15} />
            <input type="search" placeholder="Cerca ospite, camera, tratta, autista…" value={search} onChange={(event) => setSearch(event.target.value)} />
          </div>
          <Select id="transfers-status-filter" name="status-filter" value={statusFilter} onChange={setStatusFilter}>
            <option value="">Tutti gli stati</option>
            {Object.entries(TRANSFER_STATUS_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </Select>
        </div>
        <div className="dining-grid-wrap">
          <table className="dining-dense">
            <thead>
              <tr>
                <th>Data</th><th>Ora</th><th>Ospite</th><th>Camera</th><th>Tratta</th><th>Taxi</th><th>Autista</th><th>Stato</th><th>Provvigione (stima)</th><th></th>
              </tr>
            </thead>
            <tbody>
              {visible.map((transfer) => (
                <tr key={transfer.id} className={transfer.status === 'cancelled' ? 'dining-row-cancelled' : undefined}>
                  <td>{new Date(`${transfer.transfer_date}T00:00:00`).toLocaleDateString('it-IT', { day: '2-digit', month: 'short' })}</td>
                  <td>{transfer.transfer_time.slice(0, 5)}</td>
                  <td>{transfer.guest_first_name} {transfer.guest_last_name}</td>
                  <td>{transfer.room_number ?? '—'}</td>
                  <td>{transfer.route_from} → {transfer.route_to}</td>
                  <td>{transfer.taxi_company_name ?? '—'}</td>
                  <td>{transfer.driver?.name ?? '—'}</td>
                  <td><span className={`dining-pill status-${transfer.status}`}>{TRANSFER_STATUS_LABELS[transfer.status]}</span></td>
                  <td>
                    {(() => {
                      const estimate = estimateCommission(transfer, transfer.route_commission, transfer.taxi_company_id ? genericTerms.get(transfer.taxi_company_id) ?? null : null)
                      return estimate != null ? <span className="muted">~ €{estimate.toFixed(2)}</span> : '—'
                    })()}
                  </td>
                  <td>
                    {canManage ? (
                      <Button variant="secondary" size="sm" onClick={() => setEditing(transfer)}><Pencil size={13} /> Note</Button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!loading && visible.length === 0 ? <p className="muted" style={{ padding: 24, textAlign: 'center' }}>Nessun transfer trovato.</p> : null}
        </div>
      </section>
      <EditModal transfer={editing} onClose={() => setEditing(null)} onSaved={async () => { setEditing(null); await load() }} />
    </>
  )
}

function EditModal({ transfer, onClose, onSaved }: {
  transfer: TransferRow | null
  onClose: () => void
  onSaved: () => Promise<void>
}) {
  const pushUndo = useUndo()
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    setSaving(false)
    setError(null)
  }, [transfer])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!transfer) return
    setSaving(true)
    setError(null)
    try {
      const form = new FormData(event.currentTarget)
      const changes = {
        room_number: String(form.get('room_number') || '') || null,
        booking_number: String(form.get('booking_number') || '') || null,
        notes: String(form.get('notes') || '') || null,
      }
      const previous = { room_number: transfer.room_number, booking_number: transfer.booking_number, notes: transfer.notes }
      await updateTransferFields(supabase, transfer.id, changes)
      await onSaved()
      pushUndo({
        message: 'Transfer aggiornato.',
        undo: async () => {
          await updateTransferFields(supabase, transfer.id, previous)
        },
      })
    } catch (cause) {
      setError(readableTransfersError(cause))
      setSaving(false)
    }
  }

  return (
    <Modal
      open={Boolean(transfer)}
      title="Modifica transfer"
      description={transfer ? `${transfer.guest_first_name} ${transfer.guest_last_name} · ${transfer.route_from} → ${transfer.route_to}` : undefined}
      onClose={onClose}
      dismissible={false}
      footer={(
        <>
          <Button variant="secondary" onClick={onClose}>Annulla</Button>
          <Button variant="primary" type="submit" form="transfer-edit-form" disabled={saving}>{saving ? 'Salvataggio…' : 'Salva'}</Button>
        </>
      )}
    >
      <form className="modal-form" id="transfer-edit-form" onSubmit={submit}>
        <label className="form-field"><span>Camera</span><input name="room_number" maxLength={20} defaultValue={transfer?.room_number ?? ''} /></label>
        <label className="form-field"><span>N. prenotazione</span><input name="booking_number" maxLength={40} defaultValue={transfer?.booking_number ?? ''} /></label>
        <label className="form-field span2"><span>Note interne</span><textarea name="notes" rows={3} maxLength={1000} defaultValue={transfer?.notes ?? ''} /></label>
        {error ? <p className="form-error" role="alert">{error}</p> : null}
      </form>
    </Modal>
  )
}
