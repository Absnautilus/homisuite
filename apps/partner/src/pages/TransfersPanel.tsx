import type { FormEvent, ReactNode } from 'react'
import type { Vehicle } from './FleetPanel'
import { supabase } from '../lib/supabase'
import { Fragment, useEffect, useRef, useState } from 'react'
import { ChevronDown, Columns3, LayoutGrid, Link2, List, Plus } from 'lucide-react'
import { useUndo } from '@homisuite/ui'
import {
  assignDriver,
  createDriver,
  createTransferPaymentLink,
  reportDriverLocation,
  respondToTransfer,
  setTransferPayment,
  updateTripStatus,
} from '../api'
import { PAYMENT_METHOD_LABELS, TRANSFER_STATUS_LABELS } from '../types'
import type { PartnerDriver, PartnerPaymentSettings, PartnerTransfer } from '../types'
import { DriversMap } from './DriversMap'

type SubTab = 'active' | 'history'
type ViewMode = 'cards' | 'table' | 'dispatch'
type Scope = 'mine' | 'all'

const euro = new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR' })
const VIEW_MODE_KEY = 'homisuite-partner-transfers-view'

interface TransfersPanelProps {
  transfers: PartnerTransfer[]
  vehicles: Vehicle[]
  drivers: PartnerDriver[]
  single?: boolean
  // A driver-capability login (see partner_driver_role migration): only
  // ever sees their own assigned transfers (RLS), and can only start/
  // complete the trip -- never reassign a driver/vehicle or accept/
  // decline a booking, which stay dispatcher-only actions.
  isDriver?: boolean
  // This driver's own transfer_drivers.id (to tell their own rows apart
  // from colleagues'), and whether a manager has granted them the extra
  // "vede tutte le corse" permission -- see 20261230190000's migration.
  // Both ignored when isDriver is false.
  myDriverId?: string | null
  canViewAllTransfers?: boolean
  onReload: () => Promise<void>
  // Only set (and only rendered) for a non-driver login viewing the full
  // list -- the Hub's one-transfer modal and a driver's own view have no
  // use for a roster of every company driver.
  servicePartnerId?: string | null
  onDriversChanged?: () => Promise<void>
  paymentSettings?: PartnerPaymentSettings | null
}

const ARRIVAL_MODE_LABELS: Record<string, string> = {
  car: 'Auto',
  bus: 'Bus',
  train: 'Treno',
  plane: 'Aereo',
  ship: 'Nave',
}

const HISTORY_STATUSES = new Set(['completed', 'rejected_by_taxi', 'cancelled'])

// A rejected/cancelled ride never happened, so there's nothing to collect;
// every other status can already show a recap and take a payment (the
// guest may settle up at the hotel desk before even being picked up).
const PAYABLE_STATUSES = new Set(['awaiting_taxi', 'confirmed', 'assigned', 'in_progress', 'completed'])

// A driver's own trip only ever moves through these three -- the earlier
// awaiting_taxi/confirmed stages are the dispatcher's job, not theirs.
const DRIVER_STAGE_STATUSES = new Set(['assigned', 'in_progress', 'completed'])
const DRIVER_STAGE_ORDER = ['assigned', 'in_progress', 'completed'] as const
const DRIVER_STAGE_LABELS: Record<(typeof DRIVER_STAGE_ORDER)[number], string> = {
  assigned: 'Assegnata',
  in_progress: 'In corso',
  completed: 'Conclusa',
}

// A compact three-dot progress stepper for the driver's own card -- same
// stage vocabulary as Main.dc.html's mockup, without the animated map
// (there's no real GPS feed behind it; showing one would just be fiction).
function DriverStageStepper({ status }: { status: string }) {
  const idx = DRIVER_STAGE_ORDER.indexOf(status as (typeof DRIVER_STAGE_ORDER)[number])
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, margin: '2px 0 4px' }}>
      <div style={{ display: 'flex', alignItems: 'center' }}>
        {DRIVER_STAGE_ORDER.map((stage, i) => (
          <div key={stage} style={{ display: 'flex', alignItems: 'center', flex: i === DRIVER_STAGE_ORDER.length - 1 ? 'none' : 1 }}>
            <div
              style={{
                width: 18, height: 18, borderRadius: 999, flex: 'none', display: 'flex', alignItems: 'center',
                justifyContent: 'center', fontSize: 10, fontWeight: 700, color: '#fff',
                background: i <= idx ? 'var(--accent)' : 'var(--line-strong)',
              }}
            >
              {i < idx ? '\u2713' : i + 1}
            </div>
            {i < DRIVER_STAGE_ORDER.length - 1 ? (
              <div style={{ height: 2, flex: 1, margin: '0 4px', borderRadius: 2, background: i < idx ? 'var(--accent)' : 'var(--line-strong)' }} />
            ) : null}
          </div>
        ))}
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10.5, color: 'var(--muted)' }}>
        {DRIVER_STAGE_ORDER.map((stage) => (
          <span key={stage}>{DRIVER_STAGE_LABELS[stage]}</span>
        ))}
      </div>
    </div>
  )
}

export function TransfersPanel({
  transfers, vehicles, drivers, onReload, single, isDriver, myDriverId, canViewAllTransfers,
  servicePartnerId, onDriversChanged, paymentSettings,
}: TransfersPanelProps) {
  const [subTab, setSubTab] = useState<SubTab>('active')
  const [notes, setNotes] = useState<Record<string, string>>({})
  const [vehicleChoice, choose] = useState<Record<string, string>>({})
  const vehicleFor = (t: PartnerTransfer) => vehicleChoice[t.id] ?? t.vehicle_id ?? ''
  const driverFor = (t: PartnerTransfer) => driverChoice[t.id] ?? t.driver_id ?? ''
  const changed = (t: PartnerTransfer) => vehicleFor(t) !== (t.vehicle_id ?? '') || driverFor(t) !== (t.driver_id ?? '')
  const [driverChoice, setDriverChoice] = useState<Record<string, string>>({})
  const [busyId, setBusyId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const pushUndo = useUndo()

  const [showExternalDriverForm, setShowExternalDriverForm] = useState(false)
  const [newDriverName, setNewDriverName] = useState('')
  const [newDriverPhone, setNewDriverPhone] = useState('')
  const [newDriverVehicle, setNewDriverVehicle] = useState('')
  const [savingDriver, setSavingDriver] = useState(false)
  const [linkBusyId, setLinkBusyId] = useState<string | null>(null)
  const [linkStatus, setLinkStatus] = useState<Record<string, 'shared' | 'copied' | 'error'>>({})

  async function submitExternalDriver(event: FormEvent) {
    event.preventDefault()
    if (!servicePartnerId || !newDriverName.trim() || !newDriverPhone.trim()) return
    setSavingDriver(true)
    try {
      await createDriver(servicePartnerId, newDriverName.trim(), newDriverPhone.trim(), newDriverVehicle.trim() || null)
      await onDriversChanged?.()
      setNewDriverName('')
      setNewDriverPhone('')
      setNewDriverVehicle('')
      setShowExternalDriverForm(false)
    } catch {
      setError('Non è stato possibile aggiungere l’autista. Riprova.')
    } finally {
      setSavingDriver(false)
    }
  }

  // A busy driver has a transfer actually assigned or under way right now;
  // an inactive one is "off" regardless. Real roster state, not a fake
  // location feed -- there's no device reporting where a driver actually
  // is, so this shows only what the data really knows.
  function driverStatus(driver: PartnerDriver): 'busy' | 'free' | 'off' {
    if (!driver.active) return 'off'
    const onTheRoad = transfers.some(
      (t) => t.driver_id === driver.id && (t.status === 'assigned' || t.status === 'in_progress'),
    )
    return onTheRoad ? 'busy' : 'free'
  }

  const driverStatusStyle: Record<'busy' | 'free' | 'off', { label: string; fg: string; bg: string }> = {
    free: { label: 'Libero', fg: 'var(--ok-ink)', bg: 'var(--ok-bg)' },
    busy: { label: 'In corsa', fg: 'var(--wait-ink)', bg: 'var(--wait-bg)' },
    off: { label: 'Disattivato', fg: 'var(--muted)', bg: 'var(--surface-2)' },
  }

  async function generatePaymentLink(transfer: PartnerTransfer) {
    setLinkBusyId(transfer.id)
    setError(null)
    try {
      const url = await createTransferPaymentLink(transfer.id)
      let shared = false
      if (navigator.share) {
        try {
          await navigator.share({ url, title: 'Pagamento trasferimento' })
          shared = true
        } catch {
          // Cancelled or unsupported mid-call -- fall through to copy.
        }
      }
      if (!shared) await navigator.clipboard.writeText(url)
      setLinkStatus((current) => ({ ...current, [transfer.id]: shared ? 'shared' : 'copied' }))
    } catch {
      setLinkStatus((current) => ({ ...current, [transfer.id]: 'error' }))
    } finally {
      setLinkBusyId(null)
    }
  }

  // Reports this driver's own position while they have a trip actually
  // assigned or under way -- never when idle, so a driver who's logged in
  // but off duty isn't tracked for no reason. watchPosition fires far more
  // often than the server needs, so a ref throttles real sends to about
  // once every 20s; the browser's own permission prompt (and a denial)
  // are handled by just not sending anything, no UI of their own.
  const hasActiveTrip = isDriver && !!myDriverId && transfers.some(
    (t) => t.driver_id === myDriverId && (t.status === 'assigned' || t.status === 'in_progress'),
  )
  const lastLocationSentAt = useRef(0)
  useEffect(() => {
    if (!hasActiveTrip || typeof navigator === 'undefined' || !navigator.geolocation) return
    const watchId = navigator.geolocation.watchPosition(
      (position) => {
        const now = Date.now()
        if (now - lastLocationSentAt.current < 20_000) return
        lastLocationSentAt.current = now
        void reportDriverLocation(position.coords.latitude, position.coords.longitude).catch(() => {
          // Best-effort -- a missed update just means a stale dot on the
          // dispatcher's map until the next successful one.
        })
      },
      () => {
        // Permission denied or unavailable -- nothing to report, and
        // nothing to surface here either; the driver still sees and
        // drives their own trip exactly as before this existed.
      },
      { enableHighAccuracy: false, maximumAge: 15_000 },
    )
    return () => navigator.geolocation.clearWatch(watchId)
  }, [hasActiveTrip])

  // Admin/dispatcher always gets the dense table (same idea as the hotel's
  // own transfers table); only a driver login gets a choice, remembered
  // across visits since it's a per-person reading preference, not data.
  const [viewMode, setViewMode] = useState<ViewMode>(() => {
    try {
      const stored = localStorage.getItem(VIEW_MODE_KEY)
      if (isDriver) return stored === 'table' ? 'table' : 'cards'
      return stored === 'dispatch' ? 'dispatch' : 'table'
    } catch {
      return isDriver ? 'cards' : 'table'
    }
  })
  function changeViewMode(mode: ViewMode) {
    setViewMode(mode)
    try {
      localStorage.setItem(VIEW_MODE_KEY, mode)
    } catch {
      // Private browsing or a blocked store -- the choice just won't
      // persist to the next visit, nothing else depends on it.
    }
  }
  const [scope, setScope] = useState<Scope>('mine')
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  function toggleExpanded(id: string) {
    setExpanded((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  // Which card's full detail shows in the dispatch view's own side panel --
  // a separate selection from the table/cards' per-row expand (`expanded`),
  // since the dispatch board shows one "Dettaglio corsa" slot rather than
  // expanding cards in place.
  const [selectedDispatchId, setSelectedDispatchId] = useState<string | null>(null)

  const showAllToggle = Boolean(isDriver && canViewAllTransfers)
  const scoped =
    showAllToggle && scope === 'mine' && myDriverId ? transfers.filter((t) => t.driver_id === myDriverId) : transfers
  const active = scoped.filter((t) => !HISTORY_STATUSES.has(t.status))
  const history = scoped
    .filter((t) => HISTORY_STATUSES.has(t.status))
    .sort((a, b) => `${b.transfer_date}${b.transfer_time}`.localeCompare(`${a.transfer_date}${a.transfer_time}`))
  const visible = single ? transfers : subTab === 'active' ? active : history
  const pendingCount = scoped.filter((t) => t.status === 'awaiting_taxi').length
  // A table only needs its own "Autista" column when rows can belong to
  // more than one driver -- for a plain driver login (never sees anyone
  // else's rows) or the single-transfer modal, every row is the same.
  const showDriverColumn = !isDriver || (showAllToggle && scope === 'all')

  async function respond(transfer: PartnerTransfer, status: 'confirmed' | 'rejected_by_taxi') {
    setBusyId(transfer.id)
    setError(null)
    const note = notes[transfer.id]?.trim() || null
    try {
      await respondToTransfer(transfer.id, status, note)
      await onReload()
      pushUndo({
        message: status === 'confirmed' ? 'Trasferimento confermato.' : 'Trasferimento rifiutato.',
        undo: async () => {
          await respondToTransfer(transfer.id, status === 'confirmed' ? 'rejected_by_taxi' : 'confirmed', note)
          await onReload()
        },
      })
    } catch (cause) {
      const message =
        cause && typeof cause === 'object' && 'message' in cause
          ? String((cause as { message: unknown }).message)
          : String(cause)
      if (/already_decided/i.test(message))
        setError(
          'Questo trasferimento è già stato gestito (da te o da qualcun altro). Ricarica la pagina per vedere lo stato aggiornato.',
        )
      else setError('Non è stato possibile inviare la risposta. Riprova.')
      await onReload()
    } finally {
      setBusyId(null)
    }
  }

  async function assign(transfer: PartnerTransfer) {
    const driverId = driverFor(transfer)
    if (!driverId) return
    setBusyId(transfer.id)
    setError(null)
    try {
      const { error } = await supabase.rpc('partner_dispatch', {
        p_transfer: transfer.id,
        p_driver: driverId,
        p_vehicle: vehicleFor(transfer) || null,
      })
      if (error?.code === 'PGRST202' && !vehicleFor(transfer)) {
        await assignDriver(transfer.id, driverId)
      } else if (error) {
        setError(
          error.code === '23505' || error.message.includes('driver_busy')
            ? 'Mezzo o autista già assegnato a questo orario.'
            : 'Controlla disponibilità e capienza del mezzo.',
        )
        return
      }
      await onReload()
    } catch {
      setError('Non è stato possibile assegnare l’autista. Riprova.')
    } finally {
      setBusyId(null)
    }
  }

  async function advance(transfer: PartnerTransfer, status: 'in_progress' | 'completed') {
    setBusyId(transfer.id)
    setError(null)
    try {
      await updateTripStatus(transfer.id, status)
      await onReload()
    } catch {
      setError('Non è stato possibile aggiornare lo stato della corsa. Riprova.')
    } finally {
      setBusyId(null)
    }
  }

  async function markPaid(transfer: PartnerTransfer, method: 'cash' | 'card_pos') {
    setBusyId(transfer.id)
    setError(null)
    try {
      await setTransferPayment(transfer.id, true, method)
      await onReload()
      pushUndo({
        message: `Segnato come pagato (${PAYMENT_METHOD_LABELS[method]}).`,
        undo: async () => {
          await setTransferPayment(transfer.id, false)
          await onReload()
        },
      })
    } catch {
      setError('Non è stato possibile registrare il pagamento. Riprova.')
    } finally {
      setBusyId(null)
    }
  }

  async function unmarkPaid(transfer: PartnerTransfer) {
    setBusyId(transfer.id)
    setError(null)
    const previousMethod = transfer.payment_method
    try {
      await setTransferPayment(transfer.id, false)
      await onReload()
      if (previousMethod === 'cash' || previousMethod === 'card_pos')
        pushUndo({
          message: 'Pagamento annullato.',
          undo: async () => {
            await setTransferPayment(transfer.id, true, previousMethod)
            await onReload()
          },
        })
    } catch {
      setError('Non è stato possibile annullare il pagamento. Riprova.')
    } finally {
      setBusyId(null)
    }
  }

  function assignableDrivers(transfer: PartnerTransfer) {
    return drivers.filter((d) => d.active || d.id === transfer.driver_id)
  }

  // Everything below the title/status/price recap -- shared by the full
  // card (always shown) and a table row's expanded detail (shown on tap).
  function renderDetails(transfer: PartnerTransfer) {
    return (
      <>
        <p className="partner-card-notes">
          {transfer.direction === 'arrival' ? 'Arrivo' : 'Partenza'}: {transfer.route_from} → {transfer.route_to}
        </p>
        {transfer.direction === 'arrival' && transfer.arrival_mode ? (
          <p className="partner-card-notes">
            {ARRIVAL_MODE_LABELS[transfer.arrival_mode] ?? transfer.arrival_mode}
            {transfer.flight_or_train_number ? ` ${transfer.flight_or_train_number}` : ''}
            {transfer.estimated_arrival_time ? ` · stimato ${transfer.estimated_arrival_time.slice(0, 5)}` : ''}
          </p>
        ) : null}
        {transfer.room_number ? <p className="partner-card-notes">Camera: {transfer.room_number}</p> : null}
        {transfer.booking_number ? (
          <p className="partner-card-notes">Prenotazione: {transfer.booking_number}</p>
        ) : null}
        {transfer.notes ? <p className="partner-card-notes">Note: {transfer.notes}</p> : null}
        {transfer.taxi_response_note ? (
          <p className="partner-card-notes">Nota tua: {transfer.taxi_response_note}</p>
        ) : null}
        {transfer.vehicle_id && (
          <p className="partner-card-notes">
            Mezzo: {vehicles.find((v) => v.id === transfer.vehicle_id)?.label ?? '—'}
          </p>
        )}
        {transfer.driver_name ? <p className="partner-card-notes">Autista: {transfer.driver_name}</p> : null}

        {isDriver && DRIVER_STAGE_STATUSES.has(transfer.status) ? <DriverStageStepper status={transfer.status} /> : null}

        {transfer.status === 'awaiting_taxi' ? (
          isDriver ? null : (
          <>
            <textarea
              className="partner-note-input"
              placeholder="Nota facoltativa (es. targa auto, orario confermato…)"
              value={notes[transfer.id] ?? ''}
              onChange={(event) => setNotes((current) => ({ ...current, [transfer.id]: event.target.value }))}
            />
            <div className="partner-card-actions">
              <button
                type="button"
                className="partner-btn decline"
                disabled={busyId === transfer.id}
                onClick={() => void respond(transfer, 'rejected_by_taxi')}
              >
                Rifiuta
              </button>
              <button
                type="button"
                className="partner-btn confirm"
                disabled={busyId === transfer.id}
                onClick={() => void respond(transfer, 'confirmed')}
              >
                {busyId === transfer.id ? 'Invio…' : 'Conferma'}
              </button>
            </div>
          </>
          )
        ) : transfer.status === 'confirmed' || transfer.status === 'assigned' ? (
          isDriver ? (
            transfer.status === 'assigned' && transfer.driver_id === myDriverId ? (
              <div className="partner-card-actions">
                <button
                  type="button"
                  className="partner-btn confirm"
                  disabled={busyId === transfer.id}
                  onClick={() => void advance(transfer, 'in_progress')}
                >
                  {busyId === transfer.id ? 'Invio…' : 'Avvia corsa'}
                </button>
              </div>
            ) : null
          ) : assignableDrivers(transfer).length === 0 ? (
            <p className="partner-card-notes">Aggiungi un autista in Impostazioni per poterlo assegnare.</p>
          ) : (
            <div className="partner-card-actions" style={{ justifyContent: 'space-between' }}>
              <select
                aria-label="Autista"
                value={driverChoice[transfer.id] ?? transfer.driver_id ?? ''}
                onChange={(event) =>
                  setDriverChoice((current) => ({ ...current, [transfer.id]: event.target.value }))
                }
              >
                <option value="">{transfer.status === 'assigned' ? 'Cambia autista…' : 'Scegli autista…'}</option>
                {assignableDrivers(transfer).map((driver) => (
                  <option key={driver.id} value={driver.id}>
                    {driver.name}
                  </option>
                ))}
              </select>
              {!!vehicles.length && (
                <select
                  aria-label="Mezzo"
                  value={vehicleFor(transfer)}
                  onChange={(e) => choose((old) => ({ ...old, [transfer.id]: e.target.value }))}
                >
                  <option value="">Senza mezzo</option>
                  {vehicles
                    .filter((v) => v.active)
                    .map((v) => (
                      <option disabled={v.seats < transfer.pax} value={v.id} key={v.id}>
                        {v.label} · {v.seats} posti
                      </option>
                    ))}
                </select>
              )}
              <div style={{ display: 'flex', gap: 8 }}>
                {driverFor(transfer) && changed(transfer) ? (
                  <button
                    type="button"
                    className="partner-btn confirm"
                    disabled={busyId === transfer.id}
                    onClick={() => void assign(transfer)}
                  >
                    {busyId === transfer.id ? 'Invio…' : 'Assegna'}
                  </button>
                ) : null}
                {transfer.status === 'assigned' && !changed(transfer) ? (
                  <button
                    type="button"
                    className="partner-btn confirm"
                    disabled={busyId === transfer.id}
                    onClick={() => void advance(transfer, 'in_progress')}
                  >
                    Avvia corsa
                  </button>
                ) : null}
              </div>
            </div>
          )
        ) : transfer.status === 'in_progress' ? (
          isDriver && transfer.driver_id !== myDriverId ? null : (
            <div className="partner-card-actions">
              <button
                type="button"
                className="partner-btn confirm"
                disabled={busyId === transfer.id}
                onClick={() => void advance(transfer, 'completed')}
              >
                {busyId === transfer.id ? 'Invio…' : 'Completa corsa'}
              </button>
            </div>
          )
        ) : null}

        {transfer.price != null && PAYABLE_STATUSES.has(transfer.status) ? (
          transfer.payment_status === 'paid' ? (
            <div className="partner-card-actions">
              <button
                type="button"
                className="partner-btn decline"
                disabled={busyId === transfer.id}
                onClick={() => void unmarkPaid(transfer)}
              >
                Annulla pagamento
              </button>
            </div>
          ) : (
            <div className="partner-card-actions">
              <button
                type="button"
                className="partner-btn decline"
                disabled={busyId === transfer.id}
                onClick={() => void markPaid(transfer, 'cash')}
              >
                Incassato · Contanti
              </button>
              <button
                type="button"
                className="partner-btn decline"
                disabled={busyId === transfer.id}
                onClick={() => void markPaid(transfer, 'card_pos')}
              >
                Incassato · POS
              </button>
              {paymentSettings && paymentSettings.paymentMode !== 'cash_only' ? (
                <button
                  type="button"
                  className="partner-btn decline"
                  disabled={linkBusyId === transfer.id}
                  onClick={() => void generatePaymentLink(transfer)}
                >
                  <Link2 size={13} style={{ verticalAlign: -2, marginRight: 5 }} />
                  {linkBusyId === transfer.id
                    ? 'Generazione…'
                    : linkStatus[transfer.id] === 'shared'
                      ? 'Link condiviso'
                      : linkStatus[transfer.id] === 'copied'
                        ? 'Link copiato'
                        : linkStatus[transfer.id] === 'error'
                          ? 'Riprova'
                          : 'Genera link di pagamento'}
                </button>
              ) : null}
            </div>
          )
        ) : null}
      </>
    )
  }

  function priceAndPaymentBadges(transfer: PartnerTransfer) {
    return (
      <>
        <span className="partner-card-price">{transfer.price != null ? euro.format(transfer.price) : '—'}</span>
        {transfer.price != null ? (
          <span className={`partner-badge payment-${transfer.payment_status}`}>
            {transfer.payment_status === 'paid'
              ? `Pagato${transfer.payment_method ? ` · ${PAYMENT_METHOD_LABELS[transfer.payment_method]}` : ''}`
              : 'Da pagare'}
          </span>
        ) : null}
      </>
    )
  }

  function renderDriverRoster() {
    return (
      <div className="partner-driver-roster">
        <div className="partner-driver-roster-head">
          <span>Autisti disponibili</span>
          <button
            type="button"
            className="partner-driver-roster-add-btn"
            onClick={() => setShowExternalDriverForm((current) => !current)}
          >
            <Plus size={12} /> Esterno
          </button>
        </div>

        {showExternalDriverForm ? (
          <form onSubmit={(event) => void submitExternalDriver(event)} className="partner-driver-roster-form">
            <input
              placeholder="Nome autista"
              value={newDriverName}
              onChange={(event) => setNewDriverName(event.target.value)}
              required
            />
            <input
              placeholder="Telefono"
              value={newDriverPhone}
              onChange={(event) => setNewDriverPhone(event.target.value)}
              required
            />
            <input
              placeholder="Veicolo (facoltativo)"
              value={newDriverVehicle}
              onChange={(event) => setNewDriverVehicle(event.target.value)}
            />
            <div style={{ display: 'flex', gap: 7 }}>
              <button type="submit" className="partner-btn confirm" disabled={savingDriver} style={{ flex: 1 }}>
                {savingDriver ? 'Aggiunta…' : 'Aggiungi'}
              </button>
              <button type="button" className="partner-btn decline" onClick={() => setShowExternalDriverForm(false)}>
                Annulla
              </button>
            </div>
          </form>
        ) : null}

        {drivers.length === 0 ? (
          <p className="partner-card-notes">Nessun autista. Aggiungine uno sopra o in Impostazioni.</p>
        ) : (
          <div className="partner-driver-roster-list">
            {drivers.map((driver) => {
              const status = driverStatus(driver)
              const style = driverStatusStyle[status]
              return (
                <div key={driver.id} className="partner-driver-chip">
                  <span>{driver.name}</span>
                  {driver.vehicleInfo ? <span className="muted">· {driver.vehicleInfo}</span> : null}
                  <span className="partner-badge" style={{ background: style.bg, color: style.fg }}>
                    {style.label}
                  </span>
                </div>
              )
            })}
          </div>
        )}

        <DriversMap drivers={drivers} statusOf={driverStatus} />
      </div>
    )
  }

  // The kanban-style alternative to the dense table, for a manager who wants
  // today's operation at a glance rather than a scrollable list -- same
  // data and the same action handlers as the table/cards views, just laid
  // out as Da assegnare / In corso / Completate (the real status set this
  // company's bookings actually move through), with one "Dettaglio corsa"
  // slot on the side instead of expanding each card in place.
  function renderDispatchBoard() {
    const today = new Date().toISOString().slice(0, 10)
    const toAssign = scoped.filter((t) => t.status === 'awaiting_taxi' || (t.status === 'confirmed' && !t.driver_id))
    const inProgressCol = scoped.filter((t) => t.status === 'assigned' || t.status === 'in_progress')
    const completedCol = scoped
      .filter((t) => t.status === 'completed' && t.transfer_date === today)
      .sort((a, b) => b.transfer_time.localeCompare(a.transfer_time))
    const todayCount = scoped.filter((t) => t.transfer_date === today && t.status !== 'cancelled').length
    const collectedToday = scoped
      .filter((t) => t.transfer_date === today && t.payment_status === 'paid' && t.price != null)
      .reduce((sum, t) => sum + (t.price ?? 0), 0)
    const selected = scoped.find((t) => t.id === selectedDispatchId) ?? null

    function card(transfer: PartnerTransfer, extra?: ReactNode) {
      return (
        <button
          key={transfer.id}
          type="button"
          className={`partner-dispatch-card${selectedDispatchId === transfer.id ? ' is-selected' : ''}`}
          onClick={() => setSelectedDispatchId(transfer.id)}
        >
          <div className="partner-dispatch-card-top">
            <strong>{transfer.guest_first_name} {transfer.guest_last_name}</strong>
            <span className="muted">{transfer.transfer_time.slice(0, 5)}</span>
          </div>
          <div className="muted" style={{ fontSize: 11.5 }}>
            {transfer.route_from} → {transfer.route_to} · {transfer.pax} {transfer.pax === 1 ? 'persona' : 'persone'}
          </div>
          {extra}
        </button>
      )
    }

    return (
      <div className="partner-dispatch">
        <div className="partner-dispatch-stats">
          <div className="partner-dispatch-stat">
            <span className="muted">Corse oggi</span>
            <strong>{todayCount}</strong>
          </div>
          <div className="partner-dispatch-stat">
            <span className="muted">In corso ora</span>
            <strong style={{ color: 'var(--wait-ink)' }}>{inProgressCol.length}</strong>
          </div>
          <div className="partner-dispatch-stat">
            <span className="muted">Da assegnare</span>
            <strong style={{ color: 'var(--bad-ink)' }}>{toAssign.length}</strong>
          </div>
          <div className="partner-dispatch-stat">
            <span className="muted">Incassato oggi</span>
            <strong style={{ color: 'var(--ok-ink)' }}>{euro.format(collectedToday)}</strong>
          </div>
        </div>

        <div className="partner-dispatch-board">
          <div className="partner-dispatch-col">
            <div className="partner-dispatch-col-head">
              <span className="partner-dispatch-dot" style={{ background: 'var(--bad-ink)' }} />
              Da assegnare <span className="muted">{toAssign.length}</span>
            </div>
            {toAssign.length === 0 ? <p className="partner-card-notes">Nessuna corsa da assegnare.</p> : toAssign.map((t) => card(t))}
          </div>

          <div className="partner-dispatch-col">
            <div className="partner-dispatch-col-head">
              <span className="partner-dispatch-dot" style={{ background: 'var(--wait-ink)' }} />
              In corso <span className="muted">{inProgressCol.length}</span>
            </div>
            {inProgressCol.length === 0 ? <p className="partner-card-notes">Nessuna corsa in corso.</p> : inProgressCol.map((t) =>
              card(
                t,
                <div style={{ marginTop: 6 }}>{priceAndPaymentBadges(t)}</div>,
              ),
            )}
          </div>

          <div className="partner-dispatch-col">
            <div className="partner-dispatch-col-head">
              <span className="partner-dispatch-dot" style={{ background: 'var(--ok-ink)' }} />
              Completate oggi <span className="muted">{completedCol.length}</span>
            </div>
            {completedCol.length === 0 ? <p className="partner-card-notes">Nessuna corsa completata oggi.</p> : completedCol.map((t) =>
              card(
                t,
                <div style={{ marginTop: 6 }}>{priceAndPaymentBadges(t)}</div>,
              ),
            )}
          </div>

          <div className="partner-dispatch-side">
            <div className="partner-driver-roster">
              <div className="partner-driver-roster-head"><span>Dettaglio corsa</span></div>
              {selected ? (
                <>
                  <p className="partner-card-notes" style={{ margin: 0 }}>
                    <strong style={{ color: 'var(--ink)' }}>{selected.guest_first_name} {selected.guest_last_name}</strong><br />
                    {selected.hotel_name} · {selected.route_from} → {selected.route_to} · {selected.pax} {selected.pax === 1 ? 'persona' : 'persone'}
                  </p>
                  {renderDetails(selected)}
                </>
              ) : (
                <p className="partner-card-notes">Seleziona una corsa da una delle colonne per vederne i dettagli.</p>
              )}
            </div>

            {renderDriverRoster()}
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="partner-panel">
      {error ? (
        <p className="login-error" role="alert">
          {error}
        </p>
      ) : null}

      {!single && !isDriver && servicePartnerId && viewMode !== 'dispatch' ? renderDriverRoster() : null}

      {!single && (
        <div className="partner-transfers-toolbar">
          {viewMode !== 'dispatch' ? (
            <div className="partner-subtabs">
              <button
                type="button"
                className={`partner-subtab${subTab === 'active' ? ' is-active' : ''}`}
                onClick={() => setSubTab('active')}
              >
                Attivi{pendingCount > 0 ? ` (${pendingCount})` : ''}
              </button>
              <button
                type="button"
                className={`partner-subtab${subTab === 'history' ? ' is-active' : ''}`}
                onClick={() => setSubTab('history')}
              >
                Storico
              </button>
            </div>
          ) : null}

          {showAllToggle ? (
            <div className="partner-subtabs">
              <button
                type="button"
                className={`partner-subtab${scope === 'mine' ? ' is-active' : ''}`}
                onClick={() => setScope('mine')}
              >
                Assegnate a me
              </button>
              <button
                type="button"
                className={`partner-subtab${scope === 'all' ? ' is-active' : ''}`}
                onClick={() => setScope('all')}
              >
                Tutte le corse
              </button>
            </div>
          ) : null}

          {isDriver ? (
            <div className="partner-view-toggle">
              <button
                type="button"
                className={`partner-view-btn${viewMode === 'cards' ? ' is-active' : ''}`}
                aria-label="Vista a tessere"
                title="Vista a tessere"
                onClick={() => changeViewMode('cards')}
              >
                <LayoutGrid size={16} />
              </button>
              <button
                type="button"
                className={`partner-view-btn${viewMode === 'table' ? ' is-active' : ''}`}
                aria-label="Vista a tabella"
                title="Vista a tabella"
                onClick={() => changeViewMode('table')}
              >
                <List size={16} />
              </button>
            </div>
          ) : !single ? (
            <div className="partner-view-toggle">
              <button
                type="button"
                className={`partner-view-btn${viewMode === 'table' ? ' is-active' : ''}`}
                aria-label="Vista a tabella"
                title="Vista a tabella"
                onClick={() => changeViewMode('table')}
              >
                <List size={16} />
              </button>
              <button
                type="button"
                className={`partner-view-btn${viewMode === 'dispatch' ? ' is-active' : ''}`}
                aria-label="Vista regia (dispatch)"
                title="Vista regia (dispatch)"
                onClick={() => changeViewMode('dispatch')}
              >
                <Columns3 size={16} />
              </button>
            </div>
          ) : null}
        </div>
      )}

      {viewMode === 'dispatch' && !single ? (
        renderDispatchBoard()
      ) : visible.length === 0 ? (
        <div className="partner-empty">
          {subTab === 'active' ? 'Nessun trasferimento attivo al momento.' : 'Nessun trasferimento in storico.'}
        </div>
      ) : viewMode === 'table' && !single ? (
        <div className="partner-table-wrap">
          <table className="partner-table">
            <thead>
              <tr>
                <th>Data</th>
                <th>Ospite</th>
                <th>Tratta</th>
                <th>Stato</th>
                <th>Prezzo</th>
                <th>Pagamento</th>
                {showDriverColumn ? <th>Autista</th> : null}
                <th></th>
              </tr>
            </thead>
            <tbody>
              {visible.map((transfer) => {
                const isOpen = expanded.has(transfer.id)
                return (
                  <Fragment key={transfer.id}>
                    <tr
                      className="partner-table-row"
                      onClick={() => toggleExpanded(transfer.id)}
                      aria-expanded={isOpen}
                    >
                      <td>
                        {new Date(`${transfer.transfer_date}T00:00:00`).toLocaleDateString('it-IT', {
                          day: '2-digit',
                          month: 'short',
                        })}{' '}
                        {transfer.transfer_time.slice(0, 5)}
                      </td>
                      <td>
                        {transfer.guest_first_name} {transfer.guest_last_name}
                      </td>
                      <td>
                        {transfer.route_from} → {transfer.route_to}
                      </td>
                      <td>
                        <span className={`partner-badge ${transfer.status}`}>{TRANSFER_STATUS_LABELS[transfer.status]}</span>
                      </td>
                      <td>{transfer.price != null ? euro.format(transfer.price) : '—'}</td>
                      <td>
                        {transfer.price != null ? (
                          <span className={`partner-badge payment-${transfer.payment_status}`}>
                            {transfer.payment_status === 'paid' ? 'Pagato' : 'Da pagare'}
                          </span>
                        ) : (
                          '—'
                        )}
                      </td>
                      {showDriverColumn ? <td>{transfer.driver_name ?? '—'}</td> : null}
                      <td>
                        <ChevronDown
                          size={16}
                          style={{ transform: isOpen ? 'rotate(180deg)' : undefined, transition: 'transform .15s' }}
                        />
                      </td>
                    </tr>
                    {isOpen ? (
                      <tr className="partner-table-detail-row">
                        <td colSpan={showDriverColumn ? 8 : 7}>{renderDetails(transfer)}</td>
                      </tr>
                    ) : null}
                  </Fragment>
                )
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="partner-card-grid">
          {visible.map((transfer) => {
            // single (the Hub's one-transfer modal) always shows full
            // detail -- collapsing something already shown on its own
            // would just hide it behind an extra tap for no reason.
            const isOpen = single || expanded.has(transfer.id)
            return (
              <article key={transfer.id} className="partner-card">
                <div
                  className="partner-card-top"
                  style={!single ? { cursor: 'pointer' } : undefined}
                  onClick={!single ? () => toggleExpanded(transfer.id) : undefined}
                >
                  <div>
                    <div className="partner-card-title">
                      {transfer.guest_first_name} {transfer.guest_last_name} · {transfer.pax}{' '}
                      {transfer.pax === 1 ? 'persona' : 'persone'}
                    </div>
                    <div className="partner-card-sub">
                      {new Date(`${transfer.transfer_date}T${transfer.transfer_time}`).toLocaleDateString('it-IT', {
                        weekday: 'short',
                        day: 'numeric',
                        month: 'short',
                      })}
                      {' · '}
                      {transfer.transfer_time.slice(0, 5)} · {transfer.hotel_name}
                    </div>
                  </div>
                  <span className={`partner-badge ${transfer.status}`}>{TRANSFER_STATUS_LABELS[transfer.status]}</span>
                </div>

                <div className="partner-card-price-row">
                  {priceAndPaymentBadges(transfer)}
                  {!single ? (
                    <ChevronDown
                      size={16}
                      style={{ transform: isOpen ? 'rotate(180deg)' : undefined, transition: 'transform .15s', cursor: 'pointer' }}
                      onClick={() => toggleExpanded(transfer.id)}
                    />
                  ) : null}
                </div>

                {isOpen ? renderDetails(transfer) : null}
              </article>
            )
          })}
        </div>
      )}
    </div>
  )
}
