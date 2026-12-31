import { useEffect, useRef } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { Boxes, Car, Check, Hash, Phone } from 'lucide-react'
import { TRANSFER_PAYMENT_METHOD_LABELS, TRANSFER_STATUS_LABELS } from './types'
import type { TransferRow } from './api'
import { SlideOver } from '../dining/SlideOver'

interface TransferDetailSlideOverProps {
  transfer: TransferRow | null
  canManage: boolean
  completingId: string | null
  onToggleCompleted: (transfer: TransferRow) => void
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

export function TransferDetailSlideOver({ transfer, canManage, completingId, onToggleCompleted, onEdit, onClose }: TransferDetailSlideOverProps) {
  if (!transfer) return null

  const driver = transfer.driver
  const hasLocation = driver?.last_lat != null && driver?.last_lng != null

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
        <p className="detail-hero-item">{transfer.route_from} → {transfer.route_to}</p>
        <div className="detail-hero-meta">
          <div className="m"><span className="m-icon"><Boxes size={14} /></span><span className="m-text"><span className="k">Camera</span><span className="v">{transfer.room_number ?? '—'}</span></span></div>
          <div className="m"><span className="m-icon"><Hash size={14} /></span><span className="m-text"><span className="k">Prenotazione</span><span className="v">{transfer.booking_number ?? '—'}</span></span></div>
        </div>
      </div>

      <div className="detail-card is-status">
        <div className="detail-card-head"><span className="txt">Stato</span></div>
        <div className="dining-field-grid">
          <div className="form-field"><span>Stato</span><span className={`dining-pill status-${transfer.status}`}>{TRANSFER_STATUS_LABELS[transfer.status]}</span></div>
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
          <div className="dining-field-grid">
            <div className="form-field"><span>Importo</span><span>€{transfer.price.toFixed(2)}</span></div>
            <div className="form-field">
              <span>Stato</span>
              <span className={`dining-pill status-${transfer.payment_status}`}>
                {transfer.payment_status === 'paid'
                  ? `Pagato${transfer.payment_method ? ` · ${TRANSFER_PAYMENT_METHOD_LABELS[transfer.payment_method]}` : ''}`
                  : 'Da pagare'}
              </span>
            </div>
          </div>
          {transfer.payment_status === 'unpaid' && transfer.taxi_company_payment_mode === 'stripe_connect' ? (
            <p className="dining-visibility-note" style={{ marginTop: 10 }}>Atteso via Stripe: la compagnia incassa online, nessuna azione richiesta.</p>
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
              <DriverLocationMap lat={driver.last_lat as number} lng={driver.last_lng as number} />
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
