import type { Vehicle } from './FleetPanel'
import { useState } from 'react'
import { Button, Modal, PageHeader } from '@homisuite/ui'
import { CalendarDays, Car, Inbox, Utensils } from 'lucide-react'
import { TERMINAL_RESERVATION_STATUSES, TRANSFER_STATUS_LABELS } from '../types'
import type { PartnerDriver, PartnerHotelRequest, PartnerReservation, PartnerTerms, PartnerTransfer } from '../types'
import { ServicesPanel, type Service, type RequestRow } from './ServicesPanel'
import { TransfersPanel } from './TransfersPanel'
import { ReservationsPanel } from './ReservationsPanel'
import { HotelConnections } from './HotelConnections'

const labels = { dining: 'Ristoranti', experiences: 'Experiences', specials: 'Specials', transfer: 'Transfer' }
const states: Record<string, string> = {
  confirmed: 'Confermata',
  declined: 'Rifiutata',
  completed: 'Completata',
  in_progress: 'In corso',
  cancelled: 'Annullata',
}
function localDate(offset: number) {
  const d = new Date()
  d.setDate(d.getDate() + offset)
  return d.toLocaleDateString('sv-SE')
}

export function Hub({
  catalog,
  requests,
  reservations,
  transfers,
  vehicles,
  drivers,
  reload,
  agreements,
  servicePartnerId,
  directoryAccess,
  hotelRequests,
  terms,
}: {
  catalog: Service[]
  requests: RequestRow[]
  reservations: PartnerReservation[]
  transfers: PartnerTransfer[]
  vehicles: Vehicle[]
  drivers: PartnerDriver[]
  reload: () => Promise<void>
  agreements: boolean
  servicePartnerId: string | null
  directoryAccess: boolean
  hotelRequests: PartnerHotelRequest[]
  terms: PartnerTerms[]
}) {
  const [hotel, H] = useState('')
  const [module, M] = useState('')
  const [day, D] = useState('')
  const [query, Q] = useState('')
  const [filter, F] = useState('')
  const [selected, S] = useState('')
  const today = localDate(0)
  const rows = [
    ...reservations.map((r) => ({
      id: r.id,
      module: 'dining' as const,
      guest: r.guest_name,
      hotel: r.hotel_name,
      service: r.restaurant_name,
      day: r.reservation_date,
      time: r.reservation_time,
      state: r.confirmation_status,
      pending: !TERMINAL_RESERVATION_STATUSES.includes(r.confirmation_status),
      attendance: r.confirmation_status === 'confirmed' ? r.attendance_status : null,
    })),
    ...transfers.map((t) => ({
      id: t.id,
      module: 'transfer' as const,
      guest: t.guest_first_name + ' ' + t.guest_last_name,
      hotel: t.hotel_name,
      service: t.route_from + ' → ' + t.route_to,
      day: t.transfer_date,
      time: t.transfer_time,
      state: t.status,
      pending: t.status === 'awaiting_taxi',
      attendance: null,
    })),
    ...requests.map((r) => {
      const item = catalog.find((c) => c.module === r.module && c.item === r.item)
      return {
        id: r.id,
        module: r.module,
        guest: r.guest,
        hotel: item?.hotel ?? '',
        service: item?.name ?? labels[r.module],
        day: r.day ?? '',
        time: r.at_time ?? '',
        state: r.status,
        pending: ['pending', 'requested'].includes(r.status),
        attendance: null,
      }
    }),
  ].sort((a, b) => (a.day + a.time).localeCompare(b.day + b.time))
  const hotels = [...new Set([...catalog, ...rows].map((r) => r.hotel).filter(Boolean))].sort()
  const modules = [...new Set([...catalog, ...rows].map((r) => r.module))]
  const itemKey = (r: (typeof rows)[number]) => r.module + '/' + r.id
  const detail = rows.find((r) => itemKey(r) === selected)
  const metrics = [
    { key: '', label: 'Prenotazioni', Icon: CalendarDays, match: () => true },
    { key: 'pending', label: 'Da confermare', Icon: Inbox, match: (r: (typeof rows)[number]) => r.pending },
    {
      key: 'attendance',
      label: 'Presenze da verificare',
      Icon: Utensils,
      match: (r: (typeof rows)[number]) => r.attendance === 'pending' && r.day <= today,
    },
    {
      key: 'dispatch',
      label: 'Corse da assegnare',
      Icon: Car,
      match: (r: (typeof rows)[number]) => r.module === 'transfer' && r.state === 'confirmed',
    },
  ]
  const base = rows.filter(
    (r) =>
      (!hotel || hotel === r.hotel) &&
      (!module || module === r.module) &&
      (!day || day === r.day) &&
      [r.guest, r.service, r.hotel, r.id].join(' ').toLowerCase().includes(query.trim().toLowerCase()),
  )
  const visible = base.filter(metrics.find((m) => m.key === filter)!.match)
  const status = (r: (typeof rows)[number]) =>
    r.pending
      ? 'Da confermare'
      : r.module === 'transfer'
        ? TRANSFER_STATUS_LABELS[r.state as PartnerTransfer['status']]
        : (states[r.state] ?? r.state)
  function download() {
    const cells = [
      ['Hotel', 'Servizio', 'Ospite', 'Data', 'Ora', 'Stato'],
      ...visible.map((r) => [r.hotel, r.service, r.guest, r.day, r.time, status(r)]),
    ]
    const csv = cells
      .map((line) => line.map((v) => '"' + v.replace(/^[\s]*[=+@-]/, "'$&").replaceAll('"', '""') + '"').join(';'))
      .join('\r\n')
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' }))
    a.download = 'prenotazioni.csv'
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  }
  if (agreements)
    return (
      <>
        <PageHeader
          title="Hotel e commissioni"
          description="Condizioni concordate per servizio. Le percentuali indicano le tariffe, non gli importi liquidati."
        />
        {servicePartnerId ? (
          <HotelConnections
            servicePartnerId={servicePartnerId}
            directoryAccess={directoryAccess}
            hotelRequests={hotelRequests}
            terms={terms}
            reload={reload}
          />
        ) : null}
        {!hotels.length && <p>Nessun hotel collegato.</p>}
        {hotels.map((h) => (
          <section className="partner-card" key={h}>
            <h2>{h}</h2>
            {catalog
              .filter((c) => c.hotel === h)
              .map((c) => (
                <div className="hub-agreement" key={c.module + c.item}>
                  <span>
                    {labels[c.module]} · {c.name}
                  </span>
                  <strong>
                    {c.rate == null
                      ? 'Non indicata'
                      : c.rate +
                        (c.method === 'percentage' ? '%' : ' €') +
                        (c.basis === 'per_guest' ? ' per ospite' : ' sul totale')}
                  </strong>
                </div>
              ))}
            {transfers.some((t) => t.hotel_name === h) && <span>Transfer · Consulta Flotta e listini</span>}
          </section>
        ))}
      </>
    )
  return (
    <>
      <PageHeader
        title="Panoramica"
        description="Seleziona un indicatore per filtrare le prenotazioni."
        actions={
          <Button variant="secondary" disabled={!visible.length} onClick={download}>
            Esporta CSV
          </Button>
        }
      />
      <div className="hub-filters">
        <input
          type="search"
          aria-label="Cerca"
          placeholder="Ospite o servizio"
          value={query}
          onChange={(e) => Q(e.target.value)}
        />
        <select aria-label="Hotel" value={hotel} onChange={(e) => H(e.target.value)}>
          <option value="">Tutti gli hotel</option>
          {hotels.map((h) => (
            <option key={h}>{h}</option>
          ))}
        </select>
        <select aria-label="Servizio" value={module} onChange={(e) => M(e.target.value)}>
          <option value="">Tutti i servizi</option>
          {modules.map((m) => (
            <option value={m} key={m}>
              {labels[m]}
            </option>
          ))}
        </select>
        <input aria-label="Giorno" type="date" value={day} onChange={(e) => D(e.target.value)} />
        <Button variant="secondary" onClick={() => D(today)}>
          Oggi
        </Button>
        <Button variant="secondary" onClick={() => D(localDate(1))}>
          Domani
        </Button>
        <Button
          variant="secondary"
          onClick={() => {
            D('')
            Q('')
            M('')
            H('')
            F('')
          }}
        >
          Azzera
        </Button>
      </div>
      <div className="hub-metrics">
        {metrics
          .filter(
            (m) =>
              m.key === filter ||
              ((m.key !== 'dispatch' || modules.includes('transfer')) &&
                (m.key !== 'attendance' || modules.includes('dining'))),
          )
          .map(({ key, label, Icon, match }) => (
            <button
              className="partner-card"
              key={key}
              aria-pressed={key === filter}
              onClick={() => F(key === filter ? '' : key)}
            >
              <Icon size={18} />
              {label}
              <strong>{base.filter(match).length}</strong>
            </button>
          ))}
      </div>
      <section className="partner-card">
        <h2>
          {metrics.find((m) => m.key === filter)?.label} · {visible.length}
        </h2>
        {!visible.length && <p className="muted">Nessun risultato per questa selezione.</p>}
        {visible.map((r) => (
          <button className="hub-row" key={itemKey(r)} onClick={() => S(itemKey(r))}>
            <span>
              {r.day ? r.day.split('-').reverse().join('/') : 'Da definire'}
              <small>{r.time.slice(0, 5)}</small>
            </span>
            <span>
              {r.service}
              <small>{labels[r.module]}</small>
            </span>
            <span>
              {r.guest}
              <small>{r.hotel}</small>
            </span>
            <span>
              {status(r)}
              {r.attendance && (
                <small>{{ pending: 'Da verificare', arrived: 'Presente', no_show: 'Assente' }[r.attendance]}</small>
              )}
            </span>
          </button>
        ))}
      </section>
      {detail && (
        <Modal open title={detail.service} onClose={() => S('')}>
          {detail.module === 'transfer' ? (
            <TransfersPanel
              transfers={transfers.filter((t) => t.id === detail.id)}
              vehicles={vehicles}
              drivers={drivers}
              onReload={reload}
              single
            />
          ) : detail.module === 'dining' ? (
            <ReservationsPanel reservations={reservations.filter((r) => r.id === detail.id)} onReload={reload} single />
          ) : (
            <ServicesPanel
              catalog={catalog.filter(
                (c) => c.module === detail.module && requests.some((r) => r.id === detail.id && r.item === c.item),
              )}
              requests={requests.filter((r) => r.module === detail.module && r.id === detail.id)}
              reload={reload}
            />
          )}
        </Modal>
      )}
    </>
  )
}
