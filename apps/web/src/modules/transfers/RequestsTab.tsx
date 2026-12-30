import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { Button, DatePicker, Modal, TimePicker, useRememberedState } from '@homisuite/ui'
import { Plus } from 'lucide-react'
import { FullscreenableCard } from '../../components/FullscreenableCard'
import { Select } from '../../components/Select'
import { StayLinkField } from '../../components/StayLinkField'
import { supabase } from '../../core/client'
import { useModuleRuntime } from '../../core/ModuleRuntimeContext'
import { acceptRequest, createRequestStaff, listRequests, listRoutes, rejectRequest, subscribeToRequests, type StaffRequestInput } from './api'
import { DIAL_CODES, joinPhone } from './dialCodes'
import { CountryFlag } from './CountryFlag'
import type { TransferRoute } from './types'
import type { TransferRequest } from './types'
import { TRANSFER_REQUEST_STATUS_LABELS } from './types'
import { readableTransfersError } from './readableTransfersError'
import { RequestDetailSlideOver } from './RequestDetailSlideOver'

interface RequestsTabProps {
  hotelId: string
  hotelName: string
  canManage: boolean
}

export function RequestsTab({ hotelId, hotelName, canManage }: RequestsTabProps) {
  const runtime = useModuleRuntime()
  const [requests, setRequests] = useState<TransferRequest[]>([])
  const [routes, setRoutes] = useState<TransferRoute[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [rowError, setRowError] = useState<string | null>(null)
  const [actingId, setActingId] = useState<string | null>(null)
  const [rejecting, setRejecting] = useState<TransferRequest | null>(null)
  const [creating, setCreating] = useState(false)
  const [detailId, setDetailId] = useRememberedState<string | null>('transfers.detailRequestId', null)

  // Honors Home's "apri nel modulo" deep link (?open=<id>) -- a brand new
  // tab/session, so it can't reuse the in-memory remembered-state store a
  // same-tab navigation would. Runs once; afterwards detailId behaves
  // exactly as it always did (set/cleared by the slide-over itself).
  useEffect(() => {
    const openId = new URLSearchParams(window.location.search).get('open')
    if (openId) setDetailId(openId)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const load = useCallback(async () => {
    try {
      setError(null)
      const [nextRequests, nextRoutes] = await Promise.all([listRequests(supabase, hotelId), listRoutes(supabase, hotelId)])
      setRequests(nextRequests)
      setRoutes(nextRoutes)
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
  const selectedRequest = requests.find((r) => r.id === detailId) ?? null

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
      <FullscreenableCard label="Richieste">
        <div className="section-heading split">
          <div>
            <h2>Richieste</h2>
            <p>Le richieste di transfer inviate dagli ospiti, in attesa di conferma da parte della struttura.</p>
          </div>
          {canManage && routes.length > 0 ? <button className="primary-action" type="button" onClick={() => setCreating(true)}><Plus size={17} /> Aggiungi richiesta</button> : null}
        </div>
        {error ? <div className="shell-alert error" role="alert">{error}</div> : null}
        {!loading && routes.length === 0 ? (
          <p className="muted dining-empty-hint">Crea prima una tratta nella scheda "Tratte".</p>
        ) : (
          <>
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
                  <tr
                    key={request.id}
                    className={request.status === 'rejected' ? 'dining-row-cancelled' : undefined}
                    onClick={() => setDetailId(request.id)}
                  >
                    <td>{new Date(`${request.transfer_date}T00:00:00`).toLocaleDateString('it-IT', { day: '2-digit', month: 'short' })}</td>
                    <td>{request.transfer_time.slice(0, 5)}</td>
                    <td>{request.guest_first_name} {request.guest_last_name}</td>
                    <td>{request.room_number ?? '—'}</td>
                    <td>{request.pax}</td>
                    <td>{request.route_from} → {request.route_to}</td>
                    <td><span className={`dining-pill status-${request.status}`}>{TRANSFER_REQUEST_STATUS_LABELS[request.status]}</span></td>
                    <td onClick={(event) => event.stopPropagation()}>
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
          </>
        )}
      </FullscreenableCard>
      <RejectModal
        request={rejecting}
        acting={actingId === rejecting?.id}
        onClose={() => setRejecting(null)}
        onConfirm={confirmReject}
      />
      <CreateRequestModal
        open={creating}
        hotelId={hotelId}
        hotelName={hotelName}
        routes={routes}
        onClose={() => setCreating(false)}
        onSaved={async () => { setCreating(false); await load() }}
      />
      <RequestDetailSlideOver
        request={selectedRequest}
        canManage={canManage}
        acting={actingId === selectedRequest?.id}
        onAccept={(request) => void accept(request)}
        onReject={(request) => setRejecting(request)}
        onClose={() => setDetailId(null)}
        onChanged={load}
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

// Staff taking a phone/in-person booking -- same reasoning as Experiences'
// own CreateReservationModal (ReservationsTab.tsx): a route is required
// here (unlike the guest-facing public form, which also accepts a fully
// custom route_from/route_to) since staff already maintain the Tratte
// catalog and picking from it is what drives the bag/pax-band quote.
function CreateRequestModal({ open, hotelId, hotelName, routes, onClose, onSaved }: {
  open: boolean
  hotelId: string
  hotelName: string
  routes: TransferRoute[]
  onClose: () => void
  onSaved: () => Promise<void>
}) {
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [routeId, setRouteId] = useState('')
  const [direction, setDirection] = useState<'arrival' | 'departure'>('arrival')
  const [transferDate, setTransferDate] = useState('')
  const [transferTime, setTransferTime] = useState('')
  const [phoneDial, setPhoneDial] = useState('+39')
  const [stayId, setStayId] = useState<string | null>(null)

  useEffect(() => {
    if (open) {
      setSaving(false)
      setError(null)
      setRouteId(routes[0]?.id ?? '')
      setDirection('arrival')
      setTransferDate('')
      setTransferTime('')
      setPhoneDial('+39')
      setStayId(null)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  const selectedRoute = useMemo(() => routes.find((r) => r.id === routeId) ?? null, [routes, routeId])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!selectedRoute) {
      setError('Seleziona una tratta.')
      return
    }
    if (!transferDate || !transferTime) {
      setError('Indica data e ora del transfer.')
      return
    }
    setSaving(true)
    setError(null)
    try {
      const form = new FormData(event.currentTarget)
      const bags = Number(form.get('bags') || 0)
      const input: StaffRequestInput = {
        guest_first_name: String(form.get('guest_first_name')),
        guest_last_name: String(form.get('guest_last_name')),
        guest_email: String(form.get('guest_email') || '') || null,
        guest_phone: joinPhone(phoneDial, String(form.get('guest_phone_rest') || '')),
        room_number: String(form.get('room_number') || '') || null,
        booking_number: String(form.get('booking_number') || '') || null,
        pax: Number(form.get('pax')),
        bags_personal: 0,
        bags_cabin: 0,
        bags_standard: bags,
        bags_large: 0,
        transfer_date: transferDate,
        transfer_time: transferTime,
        direction,
        route_from: direction === 'arrival' ? selectedRoute.point_label : hotelName,
        route_to: direction === 'arrival' ? hotelName : selectedRoute.point_label,
        route_id: selectedRoute.id,
        arrival_mode: null,
        estimated_arrival_time: null,
        flight_or_train_number: String(form.get('flight_or_train_number') || '') || null,
        flight_or_train_origin: String(form.get('flight_or_train_origin') || '') || null,
        notes: String(form.get('notes') || '') || null,
        stay_id: stayId,
      }
      await createRequestStaff(supabase, hotelId, input)
      await onSaved()
    } catch (cause) {
      setError(readableTransfersError(cause))
      setSaving(false)
    }
  }

  return (
    <Modal
      open={open}
      title="Aggiungi richiesta"
      description="Per una richiesta presa telefonicamente o di persona."
      onClose={onClose}
      dismissible={false}
      footer={(
        <>
          <Button variant="secondary" onClick={onClose}>Annulla</Button>
          <Button variant="primary" type="submit" form="transfer-request-form" disabled={saving}>{saving ? 'Salvataggio…' : 'Salva'}</Button>
        </>
      )}
    >
      <form className="modal-form" id="transfer-request-form" onSubmit={submit}>
        <label className="form-field"><span>Nome ospite</span><input name="guest_first_name" required minLength={1} maxLength={80} /></label>
        <label className="form-field"><span>Cognome ospite</span><input name="guest_last_name" required minLength={1} maxLength={80} /></label>
        <label className="form-field"><span>Camera</span><input name="room_number" maxLength={20} /></label>
        <label className="form-field"><span>N. prenotazione</span><input name="booking_number" maxLength={40} /></label>
        <div className="form-field span2">
          <StayLinkField client={supabase} hotelId={hotelId} stayId={stayId} disabled={saving} onLink={(id) => { setStayId(id); return Promise.resolve() }} />
        </div>
        <label className="form-field"><span>Email</span><input name="guest_email" type="email" maxLength={200} /></label>
        <div className="form-field">
          <span>Telefono</span>
          <div className="phone-dial-row">
            <Select id="request-phone-dial" name="guest_phone_dial" value={phoneDial} onChange={setPhoneDial}>
              {DIAL_CODES.map((d) => (
                <option key={d.dial} value={d.dial}>
                  <CountryFlag iso2={d.iso2} title={d.name} /> {d.name} ({d.dial})
                </option>
              ))}
            </Select>
            <input name="guest_phone_rest" maxLength={30} />
          </div>
        </div>
        <label className="form-field"><span>Numero volo / treno / crociera</span><input name="flight_or_train_number" maxLength={40} /></label>
        <label className="form-field"><span>Origine (facoltativo)</span><input name="flight_or_train_origin" maxLength={120} /></label>
        <label className="form-field"><span>Direzione</span>
          <Select id="request-direction" name="direction" value={direction} onChange={(v) => setDirection(v as 'arrival' | 'departure')}>
            <option value="arrival">Arrivo</option>
            <option value="departure">Partenza</option>
          </Select>
        </label>
        <label className="form-field"><span>Tratta</span>
          <Select id="request-route" name="route_id" value={routeId} onChange={setRouteId}>
            {routes.map((r) => <option key={r.id} value={r.id}>{r.point_label}{r.transfer_mode ? ` · ${r.transfer_mode}` : ''}</option>)}
          </Select>
        </label>
        <label className="form-field"><span>Data</span><DatePicker value={transferDate} onChange={setTransferDate} ariaLabel="Data transfer" /></label>
        <label className="form-field"><span>Ora</span><TimePicker value={transferTime} onChange={setTransferTime} ariaLabel="Ora transfer" /></label>
        <label className="form-field"><span>Persone</span><input name="pax" type="number" min={1} max={50} required defaultValue={2} /></label>
        <label className="form-field"><span>Bagagli</span><input name="bags" type="number" min={0} defaultValue={0} /></label>
        <label className="form-field span2"><span>Note</span><textarea name="notes" rows={2} maxLength={1000} spellCheck={false} /></label>
        {error ? <p className="form-error" role="alert">{error}</p> : null}
      </form>
    </Modal>
  )
}
