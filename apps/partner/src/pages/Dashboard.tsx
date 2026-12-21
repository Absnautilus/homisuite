import { useCallback, useEffect, useState } from 'react'
import { Button, Tabs } from '@homisuite/ui'
import { getMyPartner, listMyDrivers, listMyReservations, listMyTransfers, NoPartnerAccountError, subscribeToReservations, subscribeToTransfers } from '../api'
import { supabase } from '../lib/supabase'
import { TERMINAL_RESERVATION_STATUSES } from '../types'
import type { PartnerCapacity, PartnerDriver, PartnerKind, PartnerReservation, PartnerTransfer } from '../types'
import { ReservationsPanel } from './ReservationsPanel'
import { CalendarPanel } from './CalendarPanel'
import { TransfersPanel } from './TransfersPanel'
import { SettingsPanel } from './SettingsPanel'

import { ServicesPanel, type Service, type RequestRow } from './ServicesPanel'

type MainTab = 'experiences' | 'specials' | 'prenotazioni' | 'calendario' | 'impostazioni'

export function Dashboard() {
  const [servicePartnerId, setServicePartnerId] = useState<string | null>(null)
  const [businessName, setBusinessName] = useState<string | null>(null)
  const [catalog, setCatalog] = useState<Service[]>([])
  const [requests, setRequests] = useState<RequestRow[]>([])
  const [kind, setKind] = useState<PartnerKind | null>(null)
  const [capacity, setCapacity] = useState<PartnerCapacity | null>(null)
  const [reservations, setReservations] = useState<PartnerReservation[] | null>(null)
  const [transfers, setTransfers] = useState<PartnerTransfer[] | null>(null)
  const [drivers, setDrivers] = useState<PartnerDriver[]>([])
  const [error, setError] = useState<string | null>(null)
  const [noAccount, setNoAccount] = useState(false)
  const [tab, setTab] = useState<MainTab>('prenotazioni')
  const [email, setEmail] = useState<string | null>(null)

  // AuthGate only ever renders this once a session exists, so this is just
  // reading what's already there -- not re-checking whether one does.
  useEffect(() => {
    void supabase.auth.getSession().then(({ data }) => setEmail(data.session?.user.email ?? null))
  }, [])

  const load = useCallback(async () => {
    setError(null)
    try {
      const partner = await getMyPartner()
      setServicePartnerId(partner.servicePartnerId)
      setBusinessName(partner.businessName)
      setKind(partner.kind)
      setCapacity(partner.capacity)
      if (partner.kind === 'taxi_company') {
        const [transferList, driverList] = await Promise.all([listMyTransfers(), listMyDrivers()])
        setTransfers(transferList)
        setDrivers(driverList)
      } else {
        const [services, bookings] = await Promise.all([
          supabase.rpc('partner_catalog'), supabase.rpc('partner_requests'),
        ])
        if (services.error || bookings.error) throw services.error ?? bookings.error
        const items = services.data as Service[]
        setCatalog(items)
        setRequests(bookings.data ?? [])
        setReservations(items.some(c => c.module === 'dining') ? await listMyReservations() : [])
      }
    } catch (cause) {
      if (cause instanceof NoPartnerAccountError) {
        setNoAccount(true)
        return
      }
      setError('Non è stato possibile caricare le prenotazioni. Riprova tra poco.')
    }
  }, [])

  useEffect(() => { void load() }, [load])

  // Another device (staff making a booking on the guest's behalf, or the
  // guest themselves) can create/change a booking at any time -- this
  // keeps the dashboard current without the partner needing to refresh.
  useEffect(() => {
    if (kind === 'taxi_company') {
      return subscribeToTransfers(() => { void listMyTransfers().then(setTransfers).catch(() => {}) })
    }
    if (kind !== null) {
      const channel = supabase.channel('partner-services')
        .on('postgres_changes', { schema: 'public', table: 'partner_refresh', event: '*' }, load)
      let fallback: ReturnType<typeof setInterval> | undefined
      channel.subscribe(status => {
        if (status === 'SUBSCRIBED') {
          clearInterval(fallback)
          fallback = undefined
        } else if (!fallback && (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT')) {
          fallback = setInterval(load, 15000)
        }
      })
      const stop = subscribeToReservations(load)
      return () => { clearInterval(fallback); stop(); void supabase.removeChannel(channel) }
    }
  }, [kind, load])

  if (noAccount) {
    return (
      <main className="login-screen">
        <section className="login-card">
          <div className="login-copy">
            <h1>Accesso non disponibile</h1>
            <p>Il tuo account non risulta collegato a nessuna attività, oppure è stato disattivato. Contatta l'hotel che ti ha invitato.</p>
          </div>
          <Button variant="secondary" onClick={() => void supabase.auth.signOut()}>Esci</Button>
        </section>
      </main>
    )
  }

  const isTaxiCompany = kind === 'taxi_company'
  const loaded = isTaxiCompany ? transfers !== null : reservations !== null
  const pendingCount = isTaxiCompany
    ? (transfers ?? []).filter((t) => t.status === 'awaiting_taxi').length
    : (reservations ?? []).filter((r) => !TERMINAL_RESERVATION_STATUSES.includes(r.confirmation_status)).length

  const tabItems = isTaxiCompany
    ? [
        { value: 'prenotazioni', label: `Trasferimenti${pendingCount > 0 ? ` (${pendingCount})` : ''}` },
        { value: 'impostazioni', label: 'Impostazioni' },
      ]
    : [
        ...(catalog.some(c => c.module === 'dining') ? [
        { value: 'prenotazioni', label: `Prenotazioni${pendingCount > 0 ? ` (${pendingCount})` : ''}` },
        { value: 'calendario', label: 'Calendario' }] : []),
        ...(['experiences','specials'] as const).filter(m => catalog.some(c => c.module === m))
          .map(value => ({ value, label: value === 'experiences' ? 'Esperienze' : 'Specials' })),
        { value: 'impostazioni', label: 'Impostazioni' },
      ]

  const current = tabItems.some(x => x.value === tab) ? tab : tabItems[0]?.value
  const service = current === 'prenotazioni' ? 'dining' : current
  return (
    <div className="partner-app">
      <header className="partner-topbar">
        <div className="partner-topbar-brand">
          <img className="mark" src="/icon-192.png" alt="" width={30} height={30} />
          <div>
            <strong>Homisuite Partner</strong>
            {businessName ? <small>{businessName}</small> : null}
          </div>
        </div>
        <Button variant="secondary" size="sm" onClick={() => void supabase.auth.signOut()}>Esci</Button>
      </header>

      <main className="partner-main">
        {error ? <p className="login-error" role="alert">{error}</p> : null}

        <Tabs
          aria-label="Sezioni area partner"
          items={tabItems}
          value={current ?? 'impostazioni'}
          onValueChange={(value) => setTab(value as MainTab)}
        />

        {!loaded ? (
          <p className="muted">Caricamento…</p>
        ) : current === 'experiences' || current === 'specials' ? (
          <ServicesPanel catalog={catalog.filter(c => c.module === service)} requests={requests.filter(r => r.module === service)} reload={load} />
        ) : current === 'prenotazioni' ? (
          isTaxiCompany ? (
            <TransfersPanel transfers={transfers ?? []} drivers={drivers} onReload={load} />
          ) : (
            <>
              <ServicesPanel catalog={catalog.filter(c => c.module === 'dining')} requests={[]} reload={load} />
              <ReservationsPanel reservations={reservations ?? []} onReload={load} />
            </>
          )
        ) : current === 'calendario' ? (
          <CalendarPanel reservations={reservations ?? []} />
        ) : servicePartnerId && capacity ? (
          <SettingsPanel
            dining={catalog.some(c => c.module === 'dining')}
            servicePartnerId={servicePartnerId}
            initialCapacity={capacity}
            onCapacitySaved={setCapacity}
            businessName={businessName}
            email={email}
            kind={kind}
            drivers={isTaxiCompany ? drivers : null}
            onDriversChanged={async () => setDrivers(await listMyDrivers())}
          />
        ) : null}
      </main>

      <footer className="partner-footer">
        <img className="mark" src="/icon-192.png" alt="" width={18} height={18} />
        <span>Homisuite Partner</span>
      </footer>
    </div>
  )
}
