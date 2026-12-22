import { useState } from 'react'
import { Button, useUndo } from '@homisuite/ui'
import { CheckCircle2, XCircle } from 'lucide-react'
import { respondToReservation, setAttendance } from '../api'
import { ATTENDANCE_LABELS, TERMINAL_RESERVATION_STATUSES } from '../types'
import type { PartnerReservation } from '../types'

// See TERMINAL_RESERVATION_STATUSES's own header: every non-terminal status
// (the legacy 'pending' included) shows the same "awaiting your response"
// label here.
const STATUS_LABELS: Record<PartnerReservation['confirmation_status'], string> = {
  pending: 'Da confermare',
  new: 'Da confermare',
  scheduled: 'Da confermare',
  in_progress: 'Da confermare',
  unavailable: 'Da confermare',
  confirmed: 'Confermata',
  declined: 'Rifiutata',
  cancelled: 'Annullata',
}

type SubTab = 'pending' | 'history'

interface ReservationsPanelProps {
  reservations: PartnerReservation[]
  single?: boolean
  onReload: () => Promise<void>
}

export function ReservationsPanel({ reservations, onReload, single }: ReservationsPanelProps) {
  const [subTab, setSubTab] = useState<SubTab>('pending')
  const [notes, setNotes] = useState<Record<string, string>>({})
  const [respondingId, setRespondingId] = useState<string | null>(null)
  const [attendanceSavingId, setAttendanceSavingId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const pushUndo = useUndo()

  const pending = reservations.filter((r) => !TERMINAL_RESERVATION_STATUSES.includes(r.confirmation_status))
  const history = reservations
    .filter((r) => TERMINAL_RESERVATION_STATUSES.includes(r.confirmation_status))
    .sort((a, b) => `${b.reservation_date}${b.reservation_time}`.localeCompare(`${a.reservation_date}${a.reservation_time}`))
  const visible = single ? reservations : subTab === 'pending' ? pending : history

  async function respond(request: PartnerReservation, status: 'confirmed' | 'declined') {
    setRespondingId(request.id)
    setError(null)
    try {
      const undo = await respondToReservation(request.id, status, notes[request.id]?.trim() || null)
      pushUndo({ message: 'Risposta inviata', undo: async () => { await undo(); await onReload() } })
      await onReload()
    } catch (cause) {
      const message = cause && typeof cause === 'object' && 'message' in cause ? String((cause as { message: unknown }).message) : String(cause)
      if (/already_decided/i.test(message)) setError('Questa prenotazione è già stata gestita (da te o da qualcun altro). Ricarica la pagina per vedere lo stato aggiornato.')
      else if (/capacity_exceeded/i.test(message)) setError('Non c’è più posto per questo orario: confermarla supererebbe la capienza che hai impostato in Impostazioni.')
      else setError('Non è stato possibile inviare la risposta. Riprova.')
      await onReload()
    } finally {
      setRespondingId(null)
    }
  }

  // Clicking the already-selected option again clears it back to "Da
  // segnare" -- a mis-click (or a reservation that later turns out to have
  // been entered wrong) shouldn't require a third state just to undo.
  async function markAttendance(request: PartnerReservation, next: 'arrived' | 'no_show') {
    const previous = request.attendance_status
    const nextStatus = previous === next ? 'pending' : next
    setAttendanceSavingId(request.id)
    setError(null)
    try {
      await setAttendance(request.id, nextStatus)
      await onReload()
      pushUndo({
        message: `Presenza di ${request.guest_name} aggiornata.`,
        undo: async () => {
          await setAttendance(request.id, previous)
          await onReload()
        },
      })
    } catch {
      setError('Non è stato possibile aggiornare la presenza. Riprova.')
    } finally {
      setAttendanceSavingId(null)
    }
  }

  return (
    <div className="partner-panel">
      {error ? <p className="login-error" role="alert">{error}</p> : null}

      {!single && <div className="partner-subtabs">
        <button type="button" className={`partner-subtab${subTab === 'pending' ? ' is-active' : ''}`} onClick={() => setSubTab('pending')}>
          Da confermare{pending.length > 0 ? ` (${pending.length})` : ''}
        </button>
        <button type="button" className={`partner-subtab${subTab === 'history' ? ' is-active' : ''}`} onClick={() => setSubTab('history')}>
          Storico
        </button>
      </div>}

      {visible.length === 0 ? (
        <div className="partner-empty">
          {subTab === 'pending' ? 'Nessuna prenotazione da confermare al momento.' : 'Nessuna prenotazione in storico.'}
        </div>
      ) : (
      <div className="partner-card-grid">
        {visible.map((request) => (
          <article key={request.id} className="partner-card">
            <div className="partner-card-top">
              <div>
                <div className="partner-card-title">{request.guest_name} · {request.party_size} {request.party_size === 1 ? 'persona' : 'persone'}</div>
                <div className="partner-card-sub">
                  {new Date(`${request.reservation_date}T${request.reservation_time}`).toLocaleDateString('it-IT', { weekday: 'short', day: 'numeric', month: 'short' })}
                  {' · '}{request.reservation_time.slice(0, 5)} · {request.hotel_name}
                </div>
              </div>
              <span className={`partner-badge ${request.confirmation_status}`}>{STATUS_LABELS[request.confirmation_status]}</span>
            </div>

            {request.special_requests ? <p className="partner-card-notes">Richieste: {request.special_requests}</p> : null}
            {request.booking_reference ? <p className="partner-card-notes">Riferimento: {request.booking_reference}</p> : null}
            {request.confirmation_note ? <p className="partner-card-notes">Nota: {request.confirmation_note}</p> : null}

            {(single || subTab === 'history') && request.confirmation_status === 'confirmed' && request.attendance_status ? (
              <div className="partner-attendance-row">
                <span className="muted">Presenza: {ATTENDANCE_LABELS[request.attendance_status]}</span>
                <div className="partner-attendance-actions">
                  <Button
                    variant="chip"
                    size="sm"
                    pressed={request.attendance_status === 'arrived'}
                    disabled={attendanceSavingId === request.id}
                    onClick={() => void markAttendance(request, 'arrived')}
                  >
                    <CheckCircle2 size={14} /> Arrivato
                  </Button>
                  <Button
                    variant="chip"
                    size="sm"
                    pressed={request.attendance_status === 'no_show'}
                    disabled={attendanceSavingId === request.id}
                    onClick={() => void markAttendance(request, 'no_show')}
                  >
                    <XCircle size={14} /> Non presentato
                  </Button>
                </div>
              </div>
            ) : null}

            {!TERMINAL_RESERVATION_STATUSES.includes(request.confirmation_status) ? (
              <>
                <textarea
                  className="partner-note-input"
                  placeholder="Nota facoltativa (es. tavolo riservato, orario confermato alle 20:30…)"
                  value={notes[request.id] ?? ''}
                  onChange={(event) => setNotes((current) => ({ ...current, [request.id]: event.target.value }))}
                />
                <div className="partner-card-actions">
                  <button
                    type="button"
                    className="partner-btn decline"
                    disabled={respondingId === request.id}
                    onClick={() => void respond(request, 'declined')}
                  >
                    Rifiuta
                  </button>
                  <button
                    type="button"
                    className="partner-btn confirm"
                    disabled={respondingId === request.id}
                    onClick={() => void respond(request, 'confirmed')}
                  >
                    {respondingId === request.id ? 'Invio…' : 'Conferma'}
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
