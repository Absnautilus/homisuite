import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { Button, DatePicker, Modal, TimePicker, useUndo } from '@homisuite/ui'
import { Check, Pencil, Search } from 'lucide-react'
import { FullscreenableCard } from '../../components/FullscreenableCard'
import { Select } from '../../components/Select'
import { StayLinkField } from '../../components/StayLinkField'
import { supabase } from '../../core/client'
import {
  assignTaxiCompany, estimateCommission, listActiveTaxiCompaniesForHotel, listGenericTermsByTaxiCompany,
  listTransfers, setTransferCompleted, setTransferPaymentStaff, subscribeToTransfers, updateTransferFields,
  type ActiveTaxiCompany, type GenericCommissionTerms, type TransferFieldsInput, type TransferRow,
} from './api'
import { DIAL_CODES, joinPhone, splitPhone } from './dialCodes'
import { CountryFlag } from './CountryFlag'
import { TRANSFER_PAYMENT_METHOD_LABELS, TRANSFER_STATUS_LABELS } from './types'
import { readableTransfersError } from './readableTransfersError'
import { TransferDetailSlideOver } from './TransferDetailSlideOver'

interface TransfersTabProps {
  hotelId: string
  canManage: boolean
}

export function TransfersTab({ hotelId, canManage }: TransfersTabProps) {
  const [transfers, setTransfers] = useState<TransferRow[]>([])
  const [genericTerms, setGenericTerms] = useState<Map<string, GenericCommissionTerms>>(new Map())
  const [activeCompanies, setActiveCompanies] = useState<ActiveTaxiCompany[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [editing, setEditing] = useState<TransferRow | null>(null)
  const [viewing, setViewing] = useState<TransferRow | null>(null)
  const [assigning, setAssigning] = useState<string | null>(null)
  const [completingId, setCompletingId] = useState<string | null>(null)
  const [payingId, setPayingId] = useState<string | null>(null)
  const pushUndo = useUndo()

  const load = useCallback(async () => {
    try {
      setError(null)
      const [nextTransfers, nextActiveCompanies] = await Promise.all([
        listTransfers(supabase, hotelId),
        listActiveTaxiCompaniesForHotel(supabase, hotelId),
      ])
      setTransfers(nextTransfers)
      setActiveCompanies(nextActiveCompanies)
      const taxiCompanyIds = nextTransfers.map((t) => t.taxi_company_id).filter((id): id is string => Boolean(id))
      setGenericTerms(await listGenericTermsByTaxiCompany(supabase, hotelId, taxiCompanyIds))
    } catch (cause) {
      setError(readableTransfersError(cause))
    } finally {
      setLoading(false)
    }
  }, [hotelId])

  useEffect(() => { void load() }, [load])

  // Honors Home's "apri nel modulo" deep link (?open=<id>) -- opens once
  // the matching transfer has actually loaded (the slide-over needs the
  // full row, not just its id). Runs once per id so it doesn't reopen on
  // its own if the person closes it and `transfers` happens to refresh
  // afterwards.
  const [openedFromLink, setOpenedFromLink] = useState<string | null>(null)
  useEffect(() => {
    const openId = new URLSearchParams(window.location.search).get('open')
    if (!openId || openId === openedFromLink) return
    const match = transfers.find((t) => t.id === openId)
    if (match) {
      setViewing(match)
      setOpenedFromLink(openId)
    }
  }, [transfers, openedFromLink])

  // Keeps the open slide-over showing live data after any reload() --
  // without this, a mutation made from inside the panel itself (toggling
  // completato, marking a payment) would only be visible once you closed
  // and reopened it, since `viewing` is a snapshot taken at the moment of
  // the row click rather than a derived view of `transfers`.
  useEffect(() => {
    setViewing((current) => {
      if (!current) return current
      const fresh = transfers.find((t) => t.id === current.id)
      return fresh ?? current
    })
  }, [transfers])

  // Reassignment allowed from any non-terminal status, not just when
  // unassigned -- assign_transfer_taxi_company itself rejects a
  // completed/cancelled transfer, this just avoids showing a picker that
  // would only error on use.
  async function onAssign(transfer: TransferRow, taxiCompanyId: string) {
    setAssigning(transfer.id)
    setError(null)
    try {
      await assignTaxiCompany(supabase, transfer.id, taxiCompanyId || null)
      await load()
    } catch (cause) {
      setError(readableTransfersError(cause))
    } finally {
      setAssigning(null)
    }
  }

  useEffect(() => {
    return subscribeToTransfers(supabase, hotelId, () => void load())
  }, [hotelId, load])

  async function onToggleCompleted(transfer: TransferRow) {
    setCompletingId(transfer.id)
    setError(null)
    try {
      await setTransferCompleted(supabase, transfer.id, transfer.status !== 'completed', transfer.status)
      await load()
    } catch (cause) {
      setError(readableTransfersError(cause))
    } finally {
      setCompletingId(null)
    }
  }

  // Mirrors apps/partner's own markPaid/unmarkPaid: same undo affordance,
  // so a staff mis-tap is as reversible here as it is on the taxi
  // company's side.
  async function onSetPayment(transfer: TransferRow, paid: boolean, method?: 'cash' | 'card_pos') {
    setPayingId(transfer.id)
    setError(null)
    const previousMethod = transfer.payment_method
    try {
      await setTransferPaymentStaff(supabase, transfer.id, paid, method)
      await load()
      if (paid && method) {
        pushUndo({
          message: `Segnato come pagato (${TRANSFER_PAYMENT_METHOD_LABELS[method]}).`,
          undo: async () => { await setTransferPaymentStaff(supabase, transfer.id, false); await load() },
        })
      } else if (!paid && (previousMethod === 'cash' || previousMethod === 'card_pos')) {
        pushUndo({
          message: 'Pagamento annullato.',
          undo: async () => { await setTransferPaymentStaff(supabase, transfer.id, true, previousMethod); await load() },
        })
      }
    } catch (cause) {
      setError(readableTransfersError(cause))
    } finally {
      setPayingId(null)
    }
  }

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
      <FullscreenableCard label="Transfer">
        <div className="section-heading">
          <h2>Transfer</h2>
          <p>Tutti i transfer confermati, dalla conferma del taxi fino al completamento della corsa.</p>
        </div>
        {error ? <div className="shell-alert error" role="alert">{error}</div> : null}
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
                <th>Data</th><th>Ora</th><th>Ospite</th><th>Camera</th><th>Tratta</th><th>Taxi</th><th>Autista</th><th>Stato</th><th>Pagamento</th><th>Completato</th><th>Provvigione (stima)</th><th></th>
              </tr>
            </thead>
            <tbody>
              {visible.map((transfer) => (
                <tr
                  key={transfer.id}
                  className={transfer.status === 'cancelled' ? 'dining-row-cancelled' : undefined}
                  onClick={() => setViewing(transfer)}
                  style={{ cursor: 'pointer' }}
                >
                  <td>{new Date(`${transfer.transfer_date}T00:00:00`).toLocaleDateString('it-IT', { day: '2-digit', month: 'short' })}</td>
                  <td>{transfer.transfer_time.slice(0, 5)}</td>
                  <td>{transfer.guest_first_name} {transfer.guest_last_name}</td>
                  <td>{transfer.room_number ?? '—'}</td>
                  <td>{transfer.route_from} → {transfer.route_to}</td>
                  <td onClick={(event) => event.stopPropagation()}>
                    {canManage && transfer.status !== 'completed' && transfer.status !== 'cancelled' ? (
                      <Select
                        id={`transfer-taxi-company-${transfer.id}`}
                        name="taxi_company"
                        value={transfer.taxi_company_id ?? ''}
                        onChange={(v) => void onAssign(transfer, v)}
                        disabled={assigning === transfer.id}
                      >
                        <option value="">— Da assegnare —</option>
                        {transfer.taxi_company_id && !activeCompanies.some((c) => c.id === transfer.taxi_company_id) ? (
                          <option value={transfer.taxi_company_id}>{transfer.taxi_company_name} (non più attiva)</option>
                        ) : null}
                        {activeCompanies.map((company) => <option key={company.id} value={company.id}>{company.name}</option>)}
                      </Select>
                    ) : (
                      transfer.taxi_company_name ?? '—'
                    )}
                  </td>
                  <td>{transfer.driver?.name ?? '—'}</td>
                  <td><span className={`dining-pill status-${transfer.status}`}>{TRANSFER_STATUS_LABELS[transfer.status]}</span></td>
                  <td>
                    {transfer.price == null ? '—' : (
                      <span className={`dining-pill status-${transfer.payment_status}`}>
                        {transfer.payment_status === 'paid' ? 'Pagato' : 'Da pagare'}
                      </span>
                    )}
                    {transfer.payment_status === 'unpaid' && transfer.taxi_company_payment_mode === 'stripe_connect' ? (
                      <div className="muted" style={{ fontSize: 11, marginTop: 2 }}>Atteso via Stripe</div>
                    ) : null}
                  </td>
                  <td onClick={(event) => event.stopPropagation()}>
                    <button
                      type="button"
                      className={`flag-checkbox${transfer.status === 'completed' ? ' is-checked' : ''}`}
                      aria-pressed={transfer.status === 'completed'}
                      aria-label={transfer.status === 'completed' ? 'Segnato come completato' : 'Segna come completato'}
                      disabled={!canManage || transfer.status === 'cancelled' || completingId === transfer.id}
                      onClick={() => void onToggleCompleted(transfer)}
                    >
                      {transfer.status === 'completed' ? <Check size={13} /> : null}
                    </button>
                  </td>
                  <td>
                    {(() => {
                      const estimate = estimateCommission(transfer, transfer.route_commission, transfer.taxi_company_id ? genericTerms.get(transfer.taxi_company_id) ?? null : null)
                      return estimate != null ? <span className="muted">~ €{estimate.toFixed(2)}</span> : '—'
                    })()}
                  </td>
                  <td onClick={(event) => event.stopPropagation()}>
                    {canManage ? (
                      <button type="button" className="dining-activity-btn" title="Modifica transfer" aria-label="Modifica transfer" onClick={() => setEditing(transfer)}><Pencil size={15} /></button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!loading && visible.length === 0 ? <p className="muted" style={{ padding: 24, textAlign: 'center' }}>Nessun transfer trovato.</p> : null}
        </div>
      </FullscreenableCard>
      <TransferDetailSlideOver
        transfer={viewing}
        canManage={canManage}
        completingId={completingId}
        payingId={payingId}
        onToggleCompleted={(transfer) => void onToggleCompleted(transfer)}
        onSetPayment={(transfer, paid, method) => void onSetPayment(transfer, paid, method)}
        onEdit={(transfer) => { setViewing(null); setEditing(transfer) }}
        onClose={() => setViewing(null)}
      />
      <EditModal transfer={editing} onClose={() => setEditing(null)} onSaved={async () => { setEditing(null); await load() }} />
    </>
  )
}

// Controlled (not FormData-based like the old Camera/N. prenotazione/Note-
// only version) -- the phone field needs its dial code split out into the
// Select below, same as RequestDetailSlideOver's own edit form, which this
// mirrors field-for-field now that it covers more than a couple of plain
// text inputs.
function EditModal({ transfer, onClose, onSaved }: {
  transfer: TransferRow | null
  onClose: () => void
  onSaved: () => Promise<void>
}) {
  const pushUndo = useUndo()
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [firstName, setFirstName] = useState('')
  const [lastName, setLastName] = useState('')
  const [email, setEmail] = useState('')
  const [phoneDial, setPhoneDial] = useState('+39')
  const [phoneRest, setPhoneRest] = useState('')
  const [roomNumber, setRoomNumber] = useState('')
  const [bookingNumber, setBookingNumber] = useState('')
  const [pax, setPax] = useState('')
  const [bags, setBags] = useState('')
  const [date, setDate] = useState('')
  const [time, setTime] = useState('')
  const [flightNumber, setFlightNumber] = useState('')
  const [flightOrigin, setFlightOrigin] = useState('')
  const [notes, setNotes] = useState('')
  const [stayId, setStayId] = useState<string | null>(null)

  useEffect(() => {
    setSaving(false)
    setError(null)
    setFirstName(transfer?.guest_first_name ?? '')
    setLastName(transfer?.guest_last_name ?? '')
    setEmail(transfer?.guest_email ?? '')
    const { dial, rest } = splitPhone(transfer?.guest_phone ?? null)
    setPhoneDial(dial)
    setPhoneRest(rest)
    setRoomNumber(transfer?.room_number ?? '')
    setBookingNumber(transfer?.booking_number ?? '')
    setPax(transfer ? String(transfer.pax) : '')
    setBags(transfer ? String(transfer.bags_standard) : '')
    setDate(transfer?.transfer_date ?? '')
    setTime(transfer?.transfer_time?.slice(0, 5) ?? '')
    setFlightNumber(transfer?.flight_or_train_number ?? '')
    setFlightOrigin(transfer?.flight_or_train_origin ?? '')
    setNotes(transfer?.notes ?? '')
    setStayId(transfer?.stay_id ?? null)
  }, [transfer])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!transfer) return
    const paxNum = Number(pax)
    const bagsNum = Number(bags)
    if (!firstName.trim() || !lastName.trim() || !date || !time || !Number.isInteger(paxNum) || paxNum < 1) {
      setError('Controlla i dati inseriti: nome, cognome, data, ora e numero persone sono obbligatori.')
      return
    }
    setSaving(true)
    setError(null)
    const changes: TransferFieldsInput = {
      guest_first_name: firstName.trim(),
      guest_last_name: lastName.trim(),
      guest_email: email.trim() || null,
      guest_phone: joinPhone(phoneDial, phoneRest),
      room_number: roomNumber.trim() || null,
      booking_number: bookingNumber.trim() || null,
      pax: paxNum,
      bags_standard: Number.isInteger(bagsNum) && bagsNum >= 0 ? bagsNum : 0,
      transfer_date: date,
      transfer_time: time,
      flight_or_train_number: flightNumber.trim() || null,
      flight_or_train_origin: flightOrigin.trim() || null,
      notes: notes.trim() || null,
    }
    const previous: TransferFieldsInput = {
      guest_first_name: transfer.guest_first_name,
      guest_last_name: transfer.guest_last_name,
      guest_email: transfer.guest_email,
      guest_phone: transfer.guest_phone,
      room_number: transfer.room_number,
      booking_number: transfer.booking_number,
      pax: transfer.pax,
      bags_standard: transfer.bags_standard,
      transfer_date: transfer.transfer_date,
      transfer_time: transfer.transfer_time,
      flight_or_train_number: transfer.flight_or_train_number,
      flight_or_train_origin: transfer.flight_or_train_origin,
      notes: transfer.notes,
    }
    try {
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

  // Persisted immediately on pick/unpick, same as Smart Inbox's own
  // StayLinkField usage -- not bundled into the form's Save button, so
  // picking a stay doesn't require also touching every other field.
  async function linkStay(id: string | null) {
    if (!transfer) return
    await updateTransferFields(supabase, transfer.id, { stay_id: id })
    setStayId(id)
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
      <form className="modal-form dining-field-grid" id="transfer-edit-form" onSubmit={submit}>
        <label className="form-field"><span>Nome ospite</span><input value={firstName} onChange={(e) => setFirstName(e.target.value)} /></label>
        <label className="form-field"><span>Cognome ospite</span><input value={lastName} onChange={(e) => setLastName(e.target.value)} /></label>
        <label className="form-field"><span>Email</span><input type="email" value={email} onChange={(e) => setEmail(e.target.value)} /></label>
        <div className="form-field span2">
          <span>Telefono</span>
          <div className="phone-dial-row">
            <Select id="transfer-edit-phone-dial" name="guest_phone_dial" value={phoneDial} onChange={setPhoneDial}>
              {DIAL_CODES.map((d) => (
                <option key={d.dial} value={d.dial}>
                  <CountryFlag iso2={d.iso2} title={d.name} /> {d.name} ({d.dial})
                </option>
              ))}
            </Select>
            <input value={phoneRest} onChange={(e) => setPhoneRest(e.target.value)} />
          </div>
        </div>
        <label className="form-field"><span>Camera</span><input maxLength={20} value={roomNumber} onChange={(e) => setRoomNumber(e.target.value)} /></label>
        <label className="form-field"><span>N. prenotazione</span><input maxLength={40} value={bookingNumber} onChange={(e) => setBookingNumber(e.target.value)} /></label>
        {transfer ? (
          <div className="form-field span2">
            <StayLinkField client={supabase} hotelId={transfer.hotel_id} stayId={stayId} disabled={saving} onLink={linkStay} />
          </div>
        ) : null}
        <label className="form-field"><span>Data</span><DatePicker value={date} onChange={setDate} ariaLabel="Data transfer" /></label>
        <label className="form-field"><span>Ora</span><TimePicker value={time} onChange={setTime} ariaLabel="Ora transfer" /></label>
        <label className="form-field"><span>Persone</span><input type="number" min={1} value={pax} onChange={(e) => setPax(e.target.value)} /></label>
        <label className="form-field"><span>Bagagli</span><input type="number" min={0} value={bags} onChange={(e) => setBags(e.target.value)} /></label>
        <label className="form-field"><span>Numero volo / treno / crociera</span><input value={flightNumber} onChange={(e) => setFlightNumber(e.target.value)} /></label>
        <label className="form-field"><span>Origine</span><input value={flightOrigin} onChange={(e) => setFlightOrigin(e.target.value)} /></label>
        <label className="form-field span2"><span>Note interne</span><textarea rows={3} maxLength={1000} value={notes} onChange={(e) => setNotes(e.target.value)} /></label>
        {error ? <p className="form-error" role="alert">{error}</p> : null}
      </form>
    </Modal>
  )
}
