import { useCallback, useEffect, useState } from 'react'
import { Button, Modal } from '@homisuite/ui'
import { supabase } from '../../core/client'
import { useModuleRuntime } from '../../core/ModuleRuntimeContext'
import { acceptRequest, listRequests, rejectRequest, subscribeToRequests } from './api'
import type { TransferRequest } from './types'
import { TRANSFER_REQUEST_STATUS_LABELS } from './types'
import { readableTransfersError } from './readableTransfersError'

interface RequestsTabProps {
  hotelId: string
  canManage: boolean
}

export function RequestsTab({ hotelId, canManage }: RequestsTabProps) {
  const runtime = useModuleRuntime()
  const [requests, setRequests] = useState<TransferRequest[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [rowError, setRowError] = useState<string | null>(null)
  const [actingId, setActingId] = useState<string | null>(null)
  const [rejecting, setRejecting] = useState<TransferRequest | null>(null)

  const load = useCallback(async () => {
    try {
      setError(null)
      setRequests(await listRequests(supabase, hotelId))
    } catch (cause) {
      setError(readableTransfersError(cause))
    } finally {
      setLoading(false)
    }
  }, [hotelId])

  useEffect(() => { void load() }, [load])

  useEffect(() => {
    return subscribeToRequests(supabase, hotelId, () => void load())
  }, [hotelId, load])

  // Pending first (the actual work queue), everything else behind it --
  // same ordering choice as Dining's own QUEUE_STATUSES split.
  const pending = requests.filter((r) => r.status === 'pending')
  const decided = requests.filter((r) => r.status !== 'pending')

  async function accept(request: TransferRequest) {
    setActingId(request.id)
    setRowError(null)
    try {
      await acceptRequest(supabase, request.id)
      await load()
    } catch (cause) {
      setRowError(readableTransfersError(cause))
    } finally {
      setActingId(null)
    }
  }

  async function confirmReject(reason: string) {
    if (!rejecting) return
    setActingId(rejecting.id)
    setRowError(null)
    try {
      await rejectRequest(supabase, rejecting.id, runtime.profile?.id ?? null, reason || null)
      setRejecting(null)
      await load()
    } catch (cause) {
      setRowError(readableTransfersError(cause))
    } finally {
      setActingId(null)
    }
  }

  return (
    <>
      <div className="section-heading" style={{ marginBottom: 14 }}>
        <h2>Richieste</h2>
        <p>Le richieste di transfer inviate dagli ospiti, in attesa di conferma da parte della struttura.</p>
      </div>
      {error ? <div className="shell-alert error" role="alert">{error}</div> : null}
      <section className="shell-card">
        {rowError ? <div className="shell-alert error" role="alert" style={{ margin: '16px 20px 0' }}>{rowError}</div> : null}
        <div className="dining-grid-wrap">
          <table className="dining-dense">
            <thead>
              <tr>
                <th>Data</th><th>Ora</th><th>Ospite</th><th>Camera</th><th>Persone</th><th>Tratta</th><th>Stato</th><th></th>
              </tr>
            </thead>
            <tbody>
              {[...pending, ...decided].map((request) => (
                <tr key={request.id}>
                  <td>{new Date(`${request.transfer_date}T00:00:00`).toLocaleDateString('it-IT', { day: '2-digit', month: 'short' })}</td>
                  <td>{request.transfer_time.slice(0, 5)}</td>
                  <td>{request.guest_first_name} {request.guest_last_name}</td>
                  <td>{request.room_number ?? '—'}</td>
                  <td>{request.pax}</td>
                  <td>{request.route_from} → {request.route_to}</td>
                  <td><span className={`dining-pill status-${request.status}`}>{TRANSFER_REQUEST_STATUS_LABELS[request.status]}</span></td>
                  <td>
                    {canManage && request.status === 'pending' ? (
                      <div style={{ display: 'flex', gap: 6 }}>
                        <Button variant="secondary" size="sm" disabled={actingId === request.id} onClick={() => setRejecting(request)}>Rifiuta</Button>
                        <Button variant="primary" size="sm" disabled={actingId === request.id} onClick={() => void accept(request)}>
                          {actingId === request.id ? 'Invio…' : 'Accetta'}
                        </Button>
                      </div>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!loading && requests.length === 0 ? <p className="muted" style={{ padding: 24, textAlign: 'center' }}>Nessuna richiesta ricevuta.</p> : null}
        </div>
      </section>
      <RejectModal
        request={rejecting}
        acting={actingId === rejecting?.id}
        onClose={() => setRejecting(null)}
        onConfirm={confirmReject}
      />
    </>
  )
}

function RejectModal({ request, acting, onClose, onConfirm }: {
  request: TransferRequest | null
  acting: boolean
  onClose: () => void
  onConfirm: (reason: string) => Promise<void>
}) {
  const [reason, setReason] = useState('')

  useEffect(() => {
    if (request) setReason('')
  }, [request])

  return (
    <Modal
      open={Boolean(request)}
      title="Rifiutare la richiesta?"
      description={request ? `${request.guest_first_name} ${request.guest_last_name} verrà avvisato che il transfer non può essere confermato.` : undefined}
      onClose={onClose}
      dismissible={false}
      footer={(
        <>
          <Button variant="secondary" onClick={onClose}>Annulla</Button>
          <Button variant="danger" disabled={acting} onClick={() => void onConfirm(reason)}>{acting ? 'Invio…' : 'Rifiuta richiesta'}</Button>
        </>
      )}
    >
      <label className="form-field"><span>Motivo (facoltativo, visibile internamente)</span>
        <textarea rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
      </label>
    </Modal>
  )
}
