import type { PartnerDriver, PartnerTransfer } from '../types'

interface DriverHomeProps {
  transfers: PartnerTransfer[]
  myDriverId: string | null
  drivers: PartnerDriver[]
}

// A transfer still worth showing as "upcoming" to the driver -- not yet
// completed/cancelled/rejected, whatever stage it's currently at.
const UPCOMING_STATUSES = new Set(['awaiting_taxi', 'confirmed', 'assigned', 'in_progress'])

function formatEuro(amount: number) {
  return amount.toLocaleString('it-IT', { style: 'currency', currency: 'EUR' })
}

export function DriverHome({ transfers, myDriverId, drivers }: DriverHomeProps) {
  const mine = myDriverId ? transfers.filter((t) => t.driver_id === myDriverId) : []
  const me = drivers.find((d) => d.id === myDriverId) ?? null
  const today = new Date().toISOString().slice(0, 10)

  const todayCount = mine.filter((t) => t.transfer_date === today && t.status !== 'cancelled').length
  const collectedToday = mine
    .filter((t) => t.transfer_date === today && t.payment_status === 'paid' && t.price != null)
    .reduce((sum, t) => sum + (t.price ?? 0), 0)
  const next = mine
    .filter(
      (t) => UPCOMING_STATUSES.has(t.status) && `${t.transfer_date}${t.transfer_time}` >= `${today}00:00`,
    )
    .sort((a, b) => `${a.transfer_date}${a.transfer_time}`.localeCompare(`${b.transfer_date}${b.transfer_time}`))[0]

  return (
    <div className="partner-panel">
      <div className="partner-dispatch-stats">
        <div className="partner-dispatch-stat">
          <span className="muted">Corse oggi</span>
          <strong>{todayCount}</strong>
        </div>
        <div className="partner-dispatch-stat">
          <span className="muted">Incassato oggi</span>
          <strong>{formatEuro(collectedToday)}</strong>
        </div>
      </div>

      <div className="partner-driver-roster">
        <div className="partner-driver-roster-head">PROSSIMA CORSA</div>
        {next ? (
          <div>
            <strong>
              {next.guest_first_name} {next.guest_last_name}
            </strong>
            <div className="muted">
              {new Date(`${next.transfer_date}T${next.transfer_time}`).toLocaleDateString('it-IT', {
                weekday: 'short',
                day: 'numeric',
                month: 'short',
              })}
              {' · '}
              {next.transfer_time.slice(0, 5)} · {next.route_from} → {next.route_to}
            </div>
          </div>
        ) : (
          <p className="muted">Nessuna corsa in programma.</p>
        )}
      </div>

      {me ? (
        <div className="partner-driver-roster">
          <div className="partner-driver-roster-head">I TUOI DATI</div>
          <div className="partner-account-row">
            <div className="partner-account-row-label">
              <span>Nome</span>
              <small>{me.name}</small>
            </div>
          </div>
          <div className="partner-account-row">
            <div className="partner-account-row-label">
              <span>Telefono</span>
              <small>{me.phone}</small>
            </div>
          </div>
          <div className="partner-account-row">
            <div className="partner-account-row-label">
              <span>Veicolo</span>
              <small>{me.vehicleInfo ?? 'Non specificato'}</small>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}
