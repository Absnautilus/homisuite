import { useEffect, useRef, useState } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { ArrowRight, Boxes, Car, Check, Hash, Luggage, Phone, Users } from 'lucide-react'
import { TRANSFER_PAYMENT_METHOD_LABELS, TRANSFER_STATUS_LABELS, type TransferStatus } from './types'
import type { TransferRow } from './api'
import { estimateEtaMinutes } from './eta'
import { SlideOver } from '../dining/SlideOver'

// The only part of the lifecycle the mockup's stepper covers -- everything
// before a driver is assigned (awaiting_taxi/confirmed) or off that path
// (rejected_by_taxi/cancelled) keeps the plain status pill instead, since
// "Assegnata / In corso / Conclusa" has no honest place for those.
const TRIP_STEPS: { status: TransferStatus; label: string }[] = [
  { status: 'assigned', label: 'Assegnata' },
  { status: 'in_progress', label: 'In corso' },
  { status: 'completed', label: 'Conclusa' },
]
const TRIP_STEP_ORDER: Partial<Record<TransferStatus, number>> = { assigned: 0, in_progress: 1, completed: 2 }

function TripStepper({ status }: { status: TransferStatus }) {
  const currentIndex = TRIP_STEP_ORDER[status] ?? 0
  const lastIndex = TRIP_STEPS.length - 1
  return (
    <div className="transfer-trip-stepper">
      {TRIP_STEPS.map((step, index) => {
        // The final step ("Conclusa") has nothing left to progress toward
        // once its own status is reached -- unlike every earlier step, that
        // makes it done, not merely "current".
        const isDone = index < currentIndex || (index === lastIndex && index === currentIndex)
        const isCurrent = !isDone && index === currentIndex
        return (
          <div key={step.status} style={{ display: 'contents' }}>
            <div className={`transfer-trip-step${isDone ? ' is-done' : isCurrent ? ' is-current' : ''}`}>
              <span className="dot">{isDone ? <Check size={12} /> : index + 1}</span>
              <span className="label">{step.label}</span>
            </div>
            {index < lastIndex ? <div className={`transfer-trip-connector${index < currentIndex ? ' is-done' : ''}`} /> : null}
          </div>
        )
      })}
    </div>
  )
}

interface TransferDetailSlideOverProps {
  transfer: TransferRow | null
  canManage: boolean
  completingId: string | null
  payingId: string | null
  onToggleCompleted: (transfer: TransferRow) => void
  onSetPayment: (transfer: TransferRow, paid: boolean, method?: 'cash' | 'card_pos') => void
  onEdit: (transfer: TransferRow) => void
  onClose: () => void
}

function formatDate(iso: string): string {
  return new Date(`${iso}T00:00:00`).toLocaleDateString('it-IT', { day: '2-digit', month: 'long' })
}

function minutesAgo(iso: string): string {
  const minutes = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000))
  if (minutes < 1) return 'adesso'
  if (minutes === 1) return '1 minuto fa'
  if (minutes < 60) return `${minutes} minuti fa`
  const hours = Math.round(minutes / 60)
  return hours === 1 ? '1 ora fa' : `${hours} ore fa`
}

// Same divIcon-dot marker as apps/partner's DriversMap.tsx -- one driver,
// one position, so no status color coding needed here, just the accent.
function driverMarkerIcon(): L.DivIcon {
  return L.divIcon({
    className: 'transfer-driver-map-marker',
    html: '<span style="display:block;width:16px;height:16px;border-radius:50%;background:#9c4fc7;border:2px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.35)"></span>',
    iconSize: [16, 16],
    iconAnchor: [8, 8],
  })
}

// Only ever shown when the assigned driver's own browser has actually
// reported a position (transfer_drivers.last_lat/last_lng, see
// partner_report_driver_location) -- no placeholder, no animation standing
// in for data that doesn't exist.
function DriverLocationMap({ lat, lng }: { lat: number; lng: number }) {
  const containerRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!containerRef.current) return
    const map = L.map(containerRef.current, { scrollWheelZoom: false, zoomControl: false, attributionControl: false })
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19 }).addTo(map)
    L.marker([lat, lng], { icon: driverMarkerIcon() }).addTo(map)
    map.setView([lat, lng], 13)
    return () => { map.remove() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lat, lng])
  return <div ref={containerRef} className="transfer-driver-map" />
}

export function TransferDetailSlideOver({ transfer, canManage, completingId, payingId, onToggleCompleted, onSetPayment, onEdit, onClose }: TransferDetailSlideOverProps) {
  // Keeps the ETA countdown below roughly live while a trip is in progress
  // and this panel stays open -- estimateEtaMinutes itself is a pure
  // function of the clock, so ticking a counter is the only way to make it
  // recompute without waiting for an unrelated realtime change to re-render
  // this component. Hooks run unconditionally (the early return below stays
  // after them) since this component is always mounted by its parent, only
  // ever toggling `transfer` between null and a row.
  const [, forceTick] = useState(0)
  useEffect(() => {
    if (transfer?.status !== 'in_progress') return
    const id = setInterval(() => forceTick((n) => n + 1), 30000)
    return () => clearInterval(id)
  }, [transfer?.status, transfer?.id])

  if (!transfer) return null

  const driver = transfer.driver
  const hasLocation = driver?.last_lat != null && driver?.last_lng != null
  const totalBags = transfer.bags_personal + transfer.bags_cabin + transfer.bags_standard + transfer.bags_large
  const etaMinutes = transfer.status === 'in_progress'
    ? estimateEtaMinutes({ durationMinutes: transfer.route_duration_minutes, tripStartedAt: transfer.trip_started_at })
    : null

  return (
    <SlideOver
      open={Boolean(transfer)}
      onClose={onClose}
      title={`${transfer.guest_first_name} ${transfer.guest_last_name}`}
      description={`${transfer.route_from} → ${transfer.route_to} · ${formatDate(transfer.transfer_date)} alle ${transfer.transfer_time.slice(0, 5)}`}
      footer={<button type="button" className="primary-action" onClick={() => onEdit(transfer)}>Modifica dettagli</button>}
    >
      <div>
        <p className="detail-hero-name">{transfer.guest_first_name} {transfer.guest_last_name}</p>
        <div className="transfer-route">
          <div className="transfer-route-point">
            <span className="transfer-route-label">Da</span>
            <span className="transfer-route-value">{transfer.route_from}</span>
          </div>
          <span className="transfer-route-arrow"><ArrowRight size={14} /></span>
          <div className="transfer-route-point">
            <span className="transfer-route-label">A</span>
            <span className="transfer-route-value">{transfer.route_to}</span>
          </div>
        </div>
        <div className="detail-hero-meta">
          <div className="m"><span className="m-icon"><Users size={14} /></span><span className="m-text"><span className="k">Persone</span><span className="v">{transfer.pax}</span></span></div>
          <div className="m"><span className="m-icon"><Luggage size={14} /></span><span className="m-text"><span className="k">Bagagli</span><span className="v">{totalBags}</span></span></div>
          <div className="m"><span className="m-icon"><Boxes size={14} /></span><span className="m-text"><span className="k">Camera</span><span className="v">{transfer.room_number ?? '—'}</span></span></div>
          <div className="m"><span className="m-icon"><Hash size={14} /></span><span className="m-text"><span className="k">Prenotazione</span><span className="v">{transfer.booking_number ?? '—'}</span></span></div>
        </div>
      </div>

      <div className="detail-card is-status">
        <div className="detail-card-head"><span className="txt">Stato corsa</span></div>
        {transfer.status in TRIP_STEP_ORDER ? (
          <TripStepper status={transfer.status} />
        ) : (
          <div className="form-field"><span>Stato</span><span className={`dining-pill status-${transfer.status}`}>{TRANSFER_STATUS_LABELS[transfer.status]}</span></div>
        )}
        <div className="dining-field-grid" style={{ marginTop: 10 }}>
          <div className="form-field"><span>Taxi</span><span>{transfer.taxi_company_name ?? '—'}</span></div>
        </div>
        {canManage && transfer.status !== 'cancelled' ? (
          <label className="form-field" style={{ marginTop: 10, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <button
              type="button"
              className={`flag-checkbox${transfer.status === 'completed' ? ' is-checked' : ''}`}
              aria-pressed={transfer.status === 'completed'}
              disabled={completingId === transfer.id}
              onClick={() => onToggleCompleted(transfer)}
            >
              {transfer.status === 'completed' ? <Check size={13} /> : null}
            </button>
            <span>Segna come completato</span>
          </label>
        ) : null}
      </div>

      {transfer.price != null ? (
        <div className="detail-card">
          <div className="detail-card-head"><span className="txt">Pagamento</span></div>
          <div className={`transfer-payment-banner status-${transfer.payment_status}`}>
            <span>€{transfer.price.toFixed(2)}</span>
            <span>
              {transfer.payment_status === 'paid'
                ? `Pagato${transfer.payment_method ? ` · ${TRANSFER_PAYMENT_METHOD_LABELS[transfer.payment_method]}` : ''}`
                : 'Da pagare'}
            </span>
          </div>
          {transfer.payment_status === 'unpaid' && transfer.taxi_company_payment_mode === 'stripe_connect' ? (
            <p className="dining-visibility-note" style={{ marginTop: 10 }}>Atteso via Stripe: la compagnia incassa online, nessuna azione richiesta. Se l'ospite ha comunque pagato in hotel, puoi comunque segnarlo qui sotto.</p>
          ) : null}
          {canManage && transfer.status !== 'cancelled' ? (
            <div style={{ marginTop: 10, display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              {transfer.payment_status === 'paid' ? (
                <button type="button" className="secondary-action" disabled={payingId === transfer.id} onClick={() => onSetPayment(transfer, false)}>
                  Annulla pagamento
                </button>
              ) : (
                <>
                  <button type="button" className="secondary-action" disabled={payingId === transfer.id} onClick={() => onSetPayment(transfer, true, 'cash')}>
                    Incassato · Contanti
                  </button>
                  <button type="button" className="secondary-action" disabled={payingId === transfer.id} onClick={() => onSetPayment(transfer, true, 'card_pos')}>
                    Incassato · POS
                  </button>
                </>
              )}
            </div>
          ) : null}
        </div>
      ) : null}

      {driver ? (
        <div className="detail-card">
          <div className="detail-card-head"><span className="txt">Autista</span></div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: hasLocation ? 10 : 0 }}>
            <span style={{ width: 34, height: 34, borderRadius: 999, background: 'var(--surface-2, #f4f5fc)', display: 'flex', alignItems: 'center', justifyContent: 'center', flex: 'none' }}>
              <Car size={16} />
            </span>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontWeight: 700, fontSize: 13.5 }}>{driver.name}</div>
              {driver.vehicle_info ? <div className="muted" style={{ fontSize: 12 }}>{driver.vehicle_info}</div> : null}
            </div>
            <a href={`tel:${driver.phone}`} className="dining-activity-btn" title="Chiama" aria-label="Chiama l'autista"><Phone size={15} /></a>
            <a
              href={`https://wa.me/${driver.phone.replace(/\D/g, '')}`}
              target="_blank"
              rel="noreferrer"
              className="dining-activity-btn"
              title="Scrivi su WhatsApp"
              aria-label="Scrivi su WhatsApp"
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M21 11.5a8.5 8.5 0 0 1-12.4 7.5L3 20l1.1-5.4A8.5 8.5 0 1 1 21 11.5z" />
              </svg>
            </a>
          </div>
          {hasLocation ? (
            <>
              <div className="transfer-driver-map-wrap">
                <DriverLocationMap lat={driver.last_lat as number} lng={driver.last_lng as number} />
                {etaMinutes != null ? (
                  <div className="transfer-eta-badge"><span className="n">{etaMinutes} min</span> stima arrivo</div>
                ) : null}
              </div>
              {driver.last_location_at ? <p className="muted" style={{ fontSize: 11, marginTop: 4 }}>Posizione aggiornata {minutesAgo(driver.last_location_at)}</p> : null}
            </>
          ) : (
            <p className="muted" style={{ fontSize: 12 }}>Nessuna posizione condivisa al momento.</p>
          )}
        </div>
      ) : null}

      <div className="detail-card">
        <div className="detail-card-head"><span className="txt">Note interne</span></div>
        <p>{transfer.notes ?? '—'}</p>
      </div>
    </SlideOver>
  )
}
