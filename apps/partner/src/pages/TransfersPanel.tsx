import type { Vehicle } from './FleetPanel'
import { supabase } from '../lib/supabase'
import { useState } from 'react'
import { useUndo } from '@homisuite/ui'
import { assignDriver, respondToTransfer, updateTripStatus } from '../api'
import { TRANSFER_STATUS_LABELS } from '../types'
import type { PartnerDriver, PartnerTransfer } from '../types'

type SubTab = 'active' | 'history'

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
  onReload: () => Promise<void>
}

const ARRIVAL_MODE_LABELS: Record<string, string> = {
  car: 'Auto',
  bus: 'Bus',
  train: 'Treno',
  plane: 'Aereo',
  ship: 'Nave',
}

const HISTORY_STATUSES = new Set(['completed', 'rejected_by_taxi', 'cancelled'])

export function TransfersPanel({ transfers, vehicles, drivers, onReload, single, isDriver }: TransfersPanelProps) {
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

  const active = transfers.filter((t) => !HISTORY_STATUSES.has(t.status))
  const history = transfers
    .filter((t) => HISTORY_STATUSES.has(t.status))
    .sort((a, b) => `${b.transfer_date}${b.transfer_time}`.localeCompare(`${a.transfer_date}${a.transfer_time}`))
  const visible = single ? transfers : subTab === 'active' ? active : history
  const pendingCount = transfers.filter((t) => t.status === 'awaiting_taxi').length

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

  function assignableDrivers(transfer: PartnerTransfer) {
    return drivers.filter((d) => d.active || d.id === transfer.driver_id)
  }

  return (
    <div className="partner-panel">
      {error ? (
        <p className="login-error" role="alert">
          {error}
        </p>
      ) : null}

      {!single && (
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
      )}

      {visible.length === 0 ? (
        <div className="partner-empty">
          {subTab === 'active' ? 'Nessun trasferimento attivo al momento.' : 'Nessun trasferimento in storico.'}
        </div>
      ) : (
        <div className="partner-card-grid">
          {visible.map((transfer) => (
            <article key={transfer.id} className="partner-card">
              <div className="partner-card-top">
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

              {transfer.status === 'awaiting_taxi' ? (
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
              ) : transfer.status === 'confirmed' || transfer.status === 'assigned' ? (
                isDriver ? (
                  transfer.status === 'assigned' ? (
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
              ) : null}
            </article>
          ))}
        </div>
      )}
    </div>
  )
}
