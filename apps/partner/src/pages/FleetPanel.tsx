import { useEffect, useState } from 'react'
import { Button, PageHeader } from '@homisuite/ui'
import { Car, Ship } from 'lucide-react'
import { supabase } from '../lib/supabase'

export type VehicleType = 'car' | 'boat' | 'car_and_boat'
export type Vehicle = { id: string; label: string; seats: number; active: boolean; vehicle_type: VehicleType }

const VEHICLE_TYPE_LABELS: Record<VehicleType, string> = { car: 'Auto', boat: 'Barca', car_and_boat: 'Auto + barca' }
function VehicleTypeIcon({ type }: { type: VehicleType }) {
  if (type === 'boat') return <Ship size={14} aria-hidden="true" />
  if (type === 'car_and_boat') return (
    <span style={{ display: 'inline-flex', gap: 2 }}>
      <Car size={14} aria-hidden="true" />
      <Ship size={14} aria-hidden="true" />
    </span>
  )
  return <Car size={14} aria-hidden="true" />
}
type Route = {
  id: string
  hotel: string
  point: string
  mode: string | null
  tiers: Record<string, Record<string, number>>
  rate: number | null
  method: string | null
  basis: string | null
}
const euro = new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR' })
export function FleetPanel({
  partner,
  vehicles,
  reload,
}: {
  partner: string
  vehicles: Vehicle[]
  reload: () => Promise<void>
}) {
  const [routes, R] = useState<Route[] | null>(null)
  const [error, E] = useState('')
  const [busy, B] = useState(false)
  useEffect(() => {
    let active = true
    void supabase.rpc('partner_route_prices').then(({ data, error }) => {
      if (active) R(error ? null : (data ?? []))
    })
    return () => {
      active = false
    }
  }, [partner])
  async function save(vehicle?: Vehicle, form?: HTMLFormElement) {
    B(true)
    E('')
    try {
      const f = new FormData(form)
      const table = supabase.from('partner_vehicles')
      const { error } = vehicle
        ? await table.update({ active: !vehicle.active }).eq('id', vehicle.id).select('id').single()
        : await table.insert({
            partner_id: partner,
            label: String(f.get('label')).trim(),
            seats: Number(f.get('seats')),
            vehicle_type: String(f.get('vehicle_type') || 'car'),
          })
      if (error) {
        E(
          error.code === '23505'
            ? 'Questo mezzo è già in flotta.'
            : error.message.includes('vehicle_in_use')
              ? 'Riassegna le corse attive prima di sospendere il mezzo.'
              : 'Impossibile salvare il mezzo.',
        )
        return
      }
      form?.reset()
      await reload()
    } finally {
      B(false)
    }
  }
  return (
    <>
      <PageHeader
        title="Flotta e listini"
        description="I posti disponibili escludono l’autista. Puoi sospendere un mezzo quando non ha corse assegnate."
      />
      <section className="partner-card">
        <h2>Mezzi · {vehicles.length}</h2>
        {vehicles.map((v) => (
          <div key={v.id} className="hub-agreement">
            <strong style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <VehicleTypeIcon type={v.vehicle_type} /> {v.label}
            </strong>
            <span>
              {v.seats} posti · {VEHICLE_TYPE_LABELS[v.vehicle_type]} · {v.active ? 'Attivo' : 'Sospeso'}
            </span>
            <Button variant="secondary" size="sm" disabled={busy} onClick={() => void save(v)}>
              {v.active ? 'Sospendi' : 'Riattiva'}
            </Button>
          </div>
        ))}
        <form
          className="hub-filters fleet-form"
          onSubmit={(e) => {
            e.preventDefault()
            void save(undefined, e.currentTarget)
          }}
        >
          <input
            aria-label="Nome mezzo"
            name="label"
            placeholder="Nome o codice mezzo"
            required
            maxLength={80}
            pattern=".*\S.*"
          />
          <input
            aria-label="Posti passeggeri"
            type="number"
            placeholder="Posti passeggeri"
            required
            min={1}
            max={500}
            name="seats"
          />
          <select aria-label="Tipo di veicolo" name="vehicle_type" defaultValue="car">
            {Object.entries(VEHICLE_TYPE_LABELS).map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </select>
          <Button type="submit" disabled={busy}>
            Aggiungi mezzo
          </Button>
        </form>
        {error && <p role="alert">{error}</p>}
      </section>
      <PageHeader
        title="Tratte e tariffe"
        description="Prezzi per numero di passeggeri definiti dagli hotel che ti hanno indicato come operatore predefinito."
      />
      {!routes?.length && <p className="muted">{routes ? 'Nessuna tratta associata.' : 'Listini non disponibili.'}</p>}
      {routes?.map((r) => (
        <section className="partner-card" key={r.id}>
          <h2>
            {r.point} · {r.hotel}
          </h2>
          <p>
            {r.mode} · Commissione{' '}
            {r.rate == null
              ? 'non indicata'
              : (r.method === 'percentage' ? r.rate + '%' : euro.format(r.rate)) +
                (r.basis === 'per_guest' ? ' per ospite' : ' sul totale')}
          </p>
          <table className="fleet-table">
            <thead>
              <tr>
                <th>Passeggeri</th>
                <th>Giorno</th>
                <th>Notte</th>
              </tr>
            </thead>
            <tbody>
              {['1-4', '5', '6', '7', '8'].map((k) => (
                <tr key={k}>
                  <th scope="row">{k === '8' ? '8+' : k}</th>
                  {['day', 'night'].map((t) => {
                    const amount = r.tiers?.[t]?.[k]
                    return <td key={t}>{amount == null ? '—' : euro.format(amount)}</td>
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ))}
    </>
  )
}
