import { useState } from 'react'
import { useUndo } from '@homisuite/ui'
import { respondToTransfer } from '../api'
import { TRANSFER_STATUS_LABELS } from '../types'
import type { PartnerTransfer } from '../types'

type SubTab = 'pending' | 'history'

interface TransfersPanelProps {
  transfers: PartnerTransfer[]
  onReload: () => Promise<void>
}

const ARRIVAL_MODE_LABELS: Record<string, string> = {
  car: 'Auto', bus: 'Bus', train: 'Treno', plane: 'Aereo', ship: 'Nave',
}

export function TransfersPanel({ transfers, onReload }: TransfersPanelProps) {
  const [subTab, setSubTab] = useState<SubTab>('pending')
  const [notes, setNotes] = useState<Record<string, string>>({})
  const [respondingId, setRespondingId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const pushUndo = useUndo()

  const pending = transfers.filter((t) => t.status === 'awaiting_taxi')
  const history = transfers
    .filter((t) => t.status !== 'awaiting_taxi')
    .sort((a, b) => `${b.transfer_date}${b.transfer_time}`.localeCompare(`${a.transfer_date}${a.transfer_time}`))
  const visible = subTab === 'pending' ? pending : history

  async function respond(transfer: PartnerTransfer, status: 'confirmed' | 'rejected_by_taxi') {
    setRespondingId(transfer.id)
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
      const message = cause && typeof cause === 'object' && 'message' in cause ? String((cause as { message: unknown }).message) : String(cause)
      if (/already_decided/i.test(message)) setError('Questo trasferimento è già stato gestito (da te o da qualcun altro). Ricarica la pagina per vedere lo stato aggiornato.')
      else setError('Non è stato possibile inviare la risposta. Riprova.')
      await onReload()
    } finally {
      setRespondingId(null)
    }
  }

  return (
    <div className="partner-panel">
      {error ? <p className="login-error" role="alert">{error}</p> : null}

      <div className="partner-subtabs">
        <button type="button" className={`partner-subtab${subTab === 'pending' ? ' is-active' : ''}`} onClick={() => setSubTab('pending')}>
          Da confermare{pending.length > 0 ? ` (${pending.length})` : ''}
        </button>
        <button type="button" className={`partner-subtab${subTab === 'history' ? ' is-active' : ''}`} onClick={() => setSubTab('history')}>
          Storico
        </button>
      </div>

      {visible.length === 0 ? (
        <div className="partner-empty">
          {subTab === 'pending' ? 'Nessun trasferimento da confermare al momento.' : 'Nessun trasferimento in storico.'}
        </div>
      ) : (
      <div className="partner-card-grid">
        {visible.map((transfer) => (
          <article key={transfer.id} className="partner-card">
            <div className="partner-card-top">
              <div>
                <div className="partner-card-title">
                  {transfer.guest_first_name} {transfer.guest_last_name} · {transfer.pax} {transfer.pax === 1 ? 'persona' : 'persone'}
                </div>
                <div className="partner-card-sub">
                  {new Date(`${transfer.transfer_date}T${transfer.transfer_time}`).toLocaleDateString('it-IT', { weekday: 'short', day: 'numeric', month: 'short' })}
                  {' · '}{transfer.transfer_time.slice(0, 5)} · {transfer.hotel_name}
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
            {transfer.booking_number ? <p className="partner-card-notes">Prenotazione: {transfer.booking_number}</p> : null}
            {transfer.notes ? <p className="partner-card-notes">Note: {transfer.notes}</p> : null}
            {transfer.taxi_response_note ? <p className="partner-card-notes">Nota tua: {transfer.taxi_response_note}</p> : null}

            {subTab === 'pending' ? (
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
                    disabled={respondingId === transfer.id}
                    onClick={() => void respond(transfer, 'rejected_by_taxi')}
                  >
                    Rifiuta
                  </button>
                  <button
                    type="button"
                    className="partner-btn confirm"
                    disabled={respondingId === transfer.id}
                    onClick={() => void respond(transfer, 'confirmed')}
                  >
                    {respondingId === transfer.id ? 'Invio…' : 'Conferma'}
                  </button>
                </div>
              </>
            ) : null}
          </article>
        ))}
      </div>
      )}
    </div>
  )
}
