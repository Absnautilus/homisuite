import { Users, ReceiptText } from 'lucide-react'
import { Administration } from './Administration'
import { FleetPanel, type Vehicle } from './FleetPanel'
import { Truck } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { Hub } from './Hub'
import { ProfilePanel } from './ProfilePanel'
import { LayoutDashboard, Car, CalendarDays, Utensils, Compass, Gift, Hotel, Store, Settings } from 'lucide-react'
import { Button, ModuleNav } from '@homisuite/ui'
import {
  getMyPartner,
  listMyDrivers,
  listMyReservations,
  listMyTransfers,
  NoPartnerAccountError,
  subscribeToReservations,
  subscribeToTransfers,
} from '../api'
import { supabase } from '../lib/supabase'
import { TERMINAL_RESERVATION_STATUSES } from '../types'
import type { PartnerCapacity, PartnerDriver, PartnerKind, PartnerReservation, PartnerTransfer } from '../types'
import { ReservationsPanel } from './ReservationsPanel'
import { CalendarPanel } from './CalendarPanel'
import { TransfersPanel } from './TransfersPanel'
import { SettingsPanel } from './SettingsPanel'

import { ServicesPanel, type Service, type RequestRow } from './ServicesPanel'

type MainTab =
  | 'team'
  | 'statement'
  | 'profile'
  | 'hub'
  | 'agreements'
  | 'fleet'
  | 'transfer'
  | 'experiences'
  | 'specials'
  | 'prenotazioni'
  | 'calendario'
  | 'impostazioni'

export function Dashboard() {
  const [role, setRole] = useState('operator')
  const [servicePartnerId, setServicePartnerId] = useState<string | null>(null)
  const [businessName, setBusinessName] = useState<string | null>(null)
  const [catalog, setCatalog] = useState<Service[]>([])
  const [requests, setRequests] = useState<RequestRow[]>([])
  const [kind, setKind] = useState<PartnerKind | null>(null)
  const [capacity, setCapacity] = useState<PartnerCapacity | null>(null)
  const [reservations, setReservations] = useState<PartnerReservation[] | null>(null)
  const [transfers, setTransfers] = useState<PartnerTransfer[] | null>(null)
  const [fleetReady, setFleetReady] = useState(false)
  const [vehicles, setVehicles] = useState<Vehicle[]>([])
  const [drivers, setDrivers] = useState<PartnerDriver[]>([])
  const [error, setError] = useState<string | null>(null)
  const [noAccount, setNoAccount] = useState(false)
  const [tab, setTab] = useState<MainTab>('hub')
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
      const capability = await supabase.rpc('partner_capability', { p_partner: partner.servicePartnerId })
      setRole(capability.data === 'manager' || capability.data === 'accounts' ? capability.data : 'operator')
      if (partner.kind === 'taxi_company') {
        const [transferList, driverList] = await Promise.all([listMyTransfers(), listMyDrivers()])
        setTransfers(transferList)
        setDrivers(driverList)
        const fleet = await supabase.from('partner_vehicles').select('id,label,seats,active').order('label')
        setFleetReady(!fleet.error)
        if (fleet.error && !['PGRST205', '42P01'].includes(fleet.error.code))
          setError('Flotta non disponibile. Riprova più tardi.')
        setVehicles(fleet.data ?? [])
      }
      {
        const [services, bookings] = await Promise.all([
          supabase.rpc('partner_catalog'),
          supabase.rpc('partner_requests'),
        ])
        if (services.error || bookings.error) throw services.error ?? bookings.error
        const items = (services.data ?? []) as Service[]
        setCatalog(items)
        setRequests(bookings.data ?? [])
        setReservations(items.some((c) => c.module === 'dining') ? await listMyReservations() : [])
      }
    } catch (cause) {
      if (cause instanceof NoPartnerAccountError) {
        setNoAccount(true)
        return
      }
      setError('Non è stato possibile caricare le prenotazioni. Riprova tra poco.')
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  // Another device (staff making a booking on the guest's behalf, or the
  // guest themselves) can create/change a booking at any time -- this
  // keeps the dashboard current without the partner needing to refresh.
  useEffect(() => {
    const stopTransfers = kind === 'taxi_company' ? subscribeToTransfers(load) : undefined
    if (kind !== null) {
      const channel = supabase
        .channel('partner-services')
        .on('postgres_changes', { schema: 'public', table: 'partner_refresh', event: '*' }, load)
      let fallback: ReturnType<typeof setInterval> | undefined
      channel.subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          clearInterval(fallback)
          fallback = undefined
        } else if (!fallback && (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT')) {
          fallback = setInterval(load, 15000)
        }
      })
      const stop = subscribeToReservations(load)
      return () => {
        clearInterval(fallback)
        stopTransfers?.()
        stop()
        void supabase.removeChannel(channel)
      }
    }
  }, [kind, load])

  if (noAccount) {
    return (
      <main className="login-screen">
        <section className="login-card">
          <div className="login-copy">
            <h1>Accesso non disponibile</h1>
            <p>
              Il tuo account non risulta collegato a nessuna attività, oppure è stato disattivato. Contatta l'hotel che
              ti ha invitato.
            </p>
          </div>
          <Button variant="secondary" onClick={() => void supabase.auth.signOut()}>
            Esci
          </Button>
        </section>
      </main>
    )
  }

  const isTaxiCompany = kind === 'taxi_company'
  const loaded = reservations !== null || (isTaxiCompany && transfers !== null)
  const pendingCount = (reservations ?? []).filter(
    (r) => !TERMINAL_RESERVATION_STATUSES.includes(r.confirmation_status),
  ).length
  const tabItems = [
    { value: 'hub', label: 'Panoramica' },
    ...(isTaxiCompany
      ? [
          { value: 'transfer', label: 'Centrale Transfer' },
          ...(fleetReady ? [{ value: 'fleet', label: 'Flotta e listini' }] : []),
        ]
      : []),
    ...(catalog.some((c) => c.module === 'dining')
      ? [
          { value: 'prenotazioni', label: `Prenotazioni${pendingCount > 0 ? ` (${pendingCount})` : ''}` },
          { value: 'calendario', label: 'Calendario' },
        ]
      : []),
    ...(['experiences', 'specials'] as const)
      .filter((m) => catalog.some((c) => c.module === m))
      .map((value) => ({ value, label: value === 'experiences' ? 'Esperienze' : 'Specials' })),
    { value: 'agreements', label: 'Hotel e commissioni' },
    ...(role === 'manager' ? [{ value: 'team', label: 'Collaboratori' }] : []),
    ...(role !== 'operator' ? [{ value: 'statement', label: 'Rendiconto' }] : []),
    { value: 'profile', label: 'Profilo' },
    { value: 'impostazioni', label: 'Impostazioni' },
  ]

  const icons: Record<string, typeof Car> = {
    hub: LayoutDashboard,
    transfer: Car,
    fleet: Truck,
    prenotazioni: Utensils,
    calendario: CalendarDays,
    experiences: Compass,
    specials: Gift,
    agreements: Hotel,
    profile: Store,
    team: Users,
    statement: ReceiptText,
    impostazioni: Settings,
  }
  const current = tabItems.some((x) => x.value === tab) ? tab : tabItems[0]?.value
  const service = current === 'prenotazioni' ? 'dining' : current
  return (
    <div className="partner-app">
      <header className="partner-topbar">
        <div className="partner-topbar-brand">
          <img className="mark" src="/icon-192.png" alt="" width={30} height={30} />
          <div>
            <strong>Homisuite Partner</strong>
          </div>
        </div>
        <Button variant="secondary" size="sm" onClick={() => void supabase.auth.signOut()}>
          Esci
        </Button>
      </header>

      <main className="partner-main">
        {error ? (
          <p className="login-error" role="alert">
            {error}
          </p>
        ) : null}

        <ModuleNav
          propertyName={businessName ?? 'Homisuite'}
          moduleName="Partner Hub"
          ariaLabel="Sezioni area partner"
          items={tabItems.map((item) => {
            const Icon = icons[item.value] ?? LayoutDashboard
            return { ...item, icon: <Icon size={16} /> }
          })}
          value={current ?? 'impostazioni'}
          onValueChange={(value) => setTab(value as MainTab)}
        />

        {!loaded ? (
          <p className="muted">Caricamento…</p>
        ) : current === 'team' || current === 'statement' ? (
          <Administration key={current} team={current === 'team'} servicePartnerId={servicePartnerId} />
        ) : current === 'profile' && servicePartnerId ? (
          <ProfilePanel
            manager={role === 'manager'}
            key={servicePartnerId}
            id={servicePartnerId}
            name={businessName ?? ''}
            modules={[...catalog.map((c) => c.module), ...(isTaxiCompany ? ['transfer' as const] : [])]}
          />
        ) : current === 'hub' || current === 'agreements' ? (
          <Hub
            catalog={catalog}
            requests={requests}
            reservations={reservations ?? []}
            transfers={transfers ?? []}
            vehicles={vehicles}
            drivers={drivers}
            reload={load}
            agreements={current === 'agreements'}
          />
        ) : current === 'experiences' || current === 'specials' ? (
          <ServicesPanel
            catalog={catalog.filter((c) => c.module === service)}
            requests={requests.filter((r) => r.module === service)}
            reload={load}
          />
        ) : current === 'fleet' && servicePartnerId ? (
          <FleetPanel vehicles={vehicles} partner={servicePartnerId} reload={load} />
        ) : current === 'transfer' ? (
          <TransfersPanel transfers={transfers ?? []} vehicles={vehicles} drivers={drivers} onReload={load} />
        ) : current === 'prenotazioni' ? (
          <>
            <ServicesPanel catalog={catalog.filter((c) => c.module === 'dining')} requests={[]} reload={load} />
            <ReservationsPanel reservations={reservations ?? []} onReload={load} />
          </>
        ) : current === 'calendario' ? (
          <CalendarPanel reservations={reservations ?? []} />
        ) : servicePartnerId && capacity ? (
          <SettingsPanel
            dining={catalog.some((c) => c.module === 'dining')}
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
