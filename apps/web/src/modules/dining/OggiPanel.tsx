import { useMemo, useState } from 'react'
import { AlertTriangle, Clock3, History, Inbox } from 'lucide-react'
import { Button, useUndo } from '@homisuite/ui'
import { FullscreenableCard } from '../../components/FullscreenableCard'
import { supabase } from '../../core/client'
import { updateReservation } from './api'
import type { ConfirmationStatus, ReservationRequest, Restaurant } from './types'
import { CONFIRMATION_STATUS_LABELS, resolveRestaurantName } from './types'
import { todayIso } from './todayIso'

interface OggiPanelProps {
  reservations: ReservationRequest[]
  restaurants: Restaurant[]
  timezone: string
  canManage: boolean
  onOpenDetail: (reservationId: string) => void
  // Re-fetches the list after a queue-card claim, same "just reload"
  // pattern TuttePanel's own inline edits already use.
  onChanged: () => Promise<void>
}

function formatQueueDate(iso: string): string {
  return new Date(`${iso}T00:00:00`).toLocaleDateString('it-IT', { day: '2-digit', month: 'short' })
}

// Variant C from the approved prototype: the "Da gestire" queue grouped by
// WHY a request needs attention, not a flat grid or a single priority-
// ordered list (variants A/B the hotel owner compared it against and
// rejected) -- each group is a different staff action (contact the
// restaurant vs. propose an alternative vs. pick up something brand new),
// so grouping by that action reads faster than color alone.
const QUEUE_GROUPS: { key: ConfirmationStatus[]; label: string; tone: 'urgent' | 'waiting' | 'new'; icon: typeof AlertTriangle }[] = [
  { key: ['unavailable'], label: 'Non disponibile — serve un’alternativa', tone: 'urgent', icon: AlertTriangle },
  { key: ['in_progress'], label: 'In attesa di conferma', tone: 'waiting', icon: Clock3 },
  { key: ['new', 'pending'], label: 'Nuove richieste', tone: 'new', icon: Inbox },
]

const KIND_BY_TONE: Record<'urgent' | 'waiting' | 'new', string> = { urgent: 'unavailable', waiting: 'waiting', new: 'new' }

export function OggiPanel({ reservations, restaurants, timezone, canManage, onOpenDetail, onChanged }: OggiPanelProps) {
  const [statusFilter, setStatusFilter] = useState<ConfirmationStatus | 'tutte'>('tutte')
  const restaurantName = (reservation: ReservationRequest) => resolveRestaurantName(reservation, restaurants)
  const today = todayIso(timezone)
  const pushUndo = useUndo()

  // The button already says "Prendi in carico" -- it should actually take
  // charge, not just open the detail panel still sitting on "In attesa"
  // with the same button to press again. Best-effort: if the claim fails,
  // fall through to the detail panel anyway, where the status Select has
  // its own error handling and a retry is one click away.
  async function claim(reservationId: string) {
    if (canManage) {
      const previousStatus = reservations.find((r) => r.id === reservationId)?.confirmation_status
      try {
        await updateReservation(supabase, reservationId, { confirmation_status: 'in_progress' }, previousStatus)
        await onChanged()
        if (previousStatus) {
          pushUndo({
            message: 'Prenotazione presa in carico.',
            undo: async () => {
              await updateReservation(supabase, reservationId, { confirmation_status: previousStatus }, 'in_progress')
              await onChanged()
            },
          })
        }
      } catch {
        // Fall through to onOpenDetail below either way.
      }
    }
    onOpenDetail(reservationId)
  }

  const queueGroups = useMemo(
    () => QUEUE_GROUPS.map((group) => ({
      ...group,
      items: reservations
        .filter((r) => group.key.includes(r.confirmation_status))
        .sort((a, b) => (a.reservation_date + a.reservation_time).localeCompare(b.reservation_date + b.reservation_time)),
    })),
    [reservations],
  )
  const queueTotal = queueGroups.reduce((sum, g) => sum + g.items.length, 0)

  const todayReservations = useMemo(
    () => reservations
      .filter((r) => r.reservation_date === today)
      .filter((r) => statusFilter === 'tutte' || r.confirmation_status === statusFilter)
      .sort((a, b) => a.reservation_time.localeCompare(b.reservation_time)),
    [reservations, today, statusFilter],
  )
  const coperti = reservations.filter((r) => r.reservation_date === today).reduce((sum, r) => sum + r.party_size, 0)

  return (
    <div className="page-stack">
      <div className="dining-ops-summary">
        <strong>{reservations.filter((r) => r.reservation_date === today).length}</strong> prenotazioni oggi
        <span className="dot" />
        <strong className="accent">{queueTotal}</strong> da gestire
        <span className="dot" />
        <strong>{coperti}</strong> coperti
      </div>

      <section className="shell-card" data-tour="dining-queue">
        <div className="dining-queue-head" style={{ padding: '16px 20px 0' }}>
          <h2>Da gestire</h2>
          <span className="count">{queueTotal}</span>
        </div>
        <div style={{ padding: '10px 20px 20px', display: 'grid', gap: 4 }}>
          {queueTotal === 0 ? (
            <p className="dining-queue-empty">Nessuna richiesta in sospeso. Tutto sotto controllo.</p>
          ) : queueGroups.map((group) => group.items.length === 0 ? null : (
            <div className="dining-queue-group" key={group.label}>
              <div className={`dining-queue-group-head ${group.tone}`}>
                <group.icon size={14} />
                <span>{group.label}</span>
                <span className="n">{group.items.length}</span>
              </div>
              <div style={{ display: 'grid', gap: 8, gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))' }}>
                {group.items.map((reservation) => (
                  <article
                    className="dining-q-card"
                    data-kind={KIND_BY_TONE[group.tone]}
                    key={reservation.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => onOpenDetail(reservation.id)}
                    onKeyDown={(event) => { if (event.key === 'Enter') onOpenDetail(reservation.id) }}
                  >
                    <div className="dining-q-main">
                      <strong>{restaurantName(reservation)}</strong>
                      <span className="q-time">
                        {reservation.reservation_date !== today ? `${formatQueueDate(reservation.reservation_date)} · ` : ''}
                        {reservation.reservation_time.slice(0, 5)} · {reservation.party_size} pax
                      </span>
                    </div>
                    <div className="dining-q-sub">
                      {reservation.room_number ? `Camera ${reservation.room_number}` : 'Ospite esterno'} · {reservation.guest_name}
                    </div>
                    {reservation.guest_preference_tags.length > 0 ? (
                      <div className="dining-q-extra">{reservation.guest_preference_tags.join(' · ')}</div>
                    ) : null}
                    <button
                      className="dining-q-btn"
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation()
                        if (group.tone === 'new') void claim(reservation.id)
                        else onOpenDetail(reservation.id)
                      }}
                    >
                      {group.tone === 'new' ? 'Prendi in carico' : group.tone === 'urgent' ? 'Proponi alternativa' : 'Aggiorna'}
                    </button>
                  </article>
                ))}
              </div>
            </div>
          ))}
        </div>
      </section>

      <FullscreenableCard label="Programma di oggi" data-tour="dining-today">
        <div className="section-heading split" style={{ padding: '16px 20px 0' }}>
          <div><h2>Programma di oggi</h2></div>
        </div>
        <div className="dining-grid-toolbar">
          <Button variant="chip" pressed={statusFilter === 'tutte'} onClick={() => setStatusFilter('tutte')}>Tutte</Button>
          {(['confirmed', 'in_progress', 'new', 'unavailable', 'cancelled'] as ConfirmationStatus[]).map((status) => (
            <Button key={status} variant="chip" pressed={statusFilter === status} onClick={() => setStatusFilter(status)}>
              {CONFIRMATION_STATUS_LABELS[status]}
            </Button>
          ))}
        </div>
        <div className="dining-grid-wrap">
          <table className="dining-dense">
            <thead>
              <tr>
                <th>Ora</th><th>Camera</th><th>Ospite</th><th>Ristorante</th><th>Pax</th><th>Stato</th><th>Attività</th>
              </tr>
            </thead>
            <tbody>
              {todayReservations.map((reservation) => (
                <tr key={reservation.id} onClick={() => onOpenDetail(reservation.id)}>
                  <td>{reservation.reservation_time.slice(0, 5)}</td>
                  <td>{reservation.room_number ?? '—'}</td>
                  <td>{reservation.guest_name}</td>
                  <td>{restaurantName(reservation)}</td>
                  <td>{reservation.party_size}</td>
                  <td><span className={`dining-pill status-${reservation.confirmation_status}`}>{CONFIRMATION_STATUS_LABELS[reservation.confirmation_status]}</span></td>
                  <td onClick={(event) => event.stopPropagation()}>
                    <button
                      type="button"
                      className="dining-activity-btn"
                      onClick={() => onOpenDetail(reservation.id)}
                      aria-label={`Attività della prenotazione di ${reservation.guest_name}`}
                      title="Attività"
                    >
                      <History size={16} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {todayReservations.length === 0 ? <p className="muted" style={{ padding: '20px' }}>Nessuna prenotazione per oggi.</p> : null}
        </div>
      </FullscreenableCard>
    </div>
  )
}
