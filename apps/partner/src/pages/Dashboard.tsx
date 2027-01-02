import { Users, ReceiptText } from 'lucide-react'
import { Administration } from './Administration'
import { FleetPanel, type Vehicle } from './FleetPanel'
import { Truck } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Hub } from './Hub'
import { ProfilePanel } from './ProfilePanel'
import { LayoutDashboard, Car, CalendarDays, Utensils, Compass, Gift, Hotel, LogOut, Store, Settings } from 'lucide-react'
import { Button, ModuleNav } from '@homisuite/ui'
import {
  getCanViewAllTransfers,
  getMyDriverId,
  getMyPartner,
  listMyDrivers,
  listMyHotelRequests,
  listMyReservations,
  listMyTerms,
  listMyTransfers,
  NoPartnerAccountError,
  SignedOutError,
  selfRegisterServicePartner,
  subscribeToReservations,
  subscribeToTransfers,
} from '../api'
import { clearPendingSignup, readPendingSignup } from './SignupScreen'
import { supabase } from '../lib/supabase'
import { TERMINAL_RESERVATION_STATUSES } from '../types'
import type {
  PartnerCapacity, PartnerDriver, PartnerHotelRequest, PartnerKind, PartnerNavVisibility, PartnerPaymentSettings,
  PartnerReservation, PartnerTerms, PartnerTransfer,
} from '../types'
import { ReservationsPanel } from './ReservationsPanel'
import { CalendarPanel } from './CalendarPanel'
import { TransfersPanel } from './TransfersPanel'
import { DriverHome } from './DriverHome'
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
  const [navVisibility, setNavVisibility] = useState<PartnerNavVisibility | null>(null)
  const [paymentSettings, setPaymentSettings] = useState<PartnerPaymentSettings | null>(null)
  const [reservations, setReservations] = useState<PartnerReservation[] | null>(null)
  const [transfers, setTransfers] = useState<PartnerTransfer[] | null>(null)
  const [fleetReady, setFleetReady] = useState(false)
  const [vehicles, setVehicles] = useState<Vehicle[]>([])
  const [drivers, setDrivers] = useState<PartnerDriver[]>([])
  const [error, setError] = useState<string | null>(null)
  const [noAccount, setNoAccount] = useState(false)
  const [tab, setTab] = useState<MainTab>('hub')
  const [email, setEmail] = useState<string | null>(null)
  const [directoryAccess, setDirectoryAccess] = useState(false)
  const [hotelRequests, setHotelRequests] = useState<PartnerHotelRequest[]>([])
  const [terms, setTerms] = useState<PartnerTerms[]>([])
  const [myDriverId, setMyDriverId] = useState<string | null>(null)
  const [canViewAllTransfers, setCanViewAllTransfers] = useState(false)
  const [driverTab, setDriverTab] = useState<'dashboard' | 'transfer'>('dashboard')

  // AuthGate only ever renders this once a session exists, so this is just
  // reading what's already there -- not re-checking whether one does.
  useEffect(() => {
    void supabase.auth.getSession().then(({ data }) => setEmail(data.session?.user.email ?? null))
  }, [])

  // Signing out unmounts this. A load still running then must not go on to
  // send its remaining requests without a user.
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  const load = useCallback(async () => {
    if (!mounted.current) return
    setError(null)
    try {
      const partner = await getMyPartner()
      if (!mounted.current) return
      // Confirms a pending self-registration (if any) truly finished --
      // only cleared once an account demonstrably exists, never pre-
      // emptively in the catch block below, so a genuinely failed attempt
      // keeps retrying on the next load instead of being silently dropped.
      clearPendingSignup()
      setServicePartnerId(partner.servicePartnerId)
      setBusinessName(partner.businessName)
      setKind(partner.kind)
      setCapacity(partner.capacity)
      setNavVisibility(partner.navVisibility)
      setDirectoryAccess(partner.directoryAccess)
      setPaymentSettings(partner.paymentSettings)
      const [hotelRequestList, termsList] = await Promise.all([listMyHotelRequests(), listMyTerms()])
      if (!mounted.current) return
      setHotelRequests(hotelRequestList)
      setTerms(termsList)
      const capability = await supabase.rpc('partner_capability', { p_partner: partner.servicePartnerId })
      if (!mounted.current) return
      setRole(
        capability.data === 'manager' || capability.data === 'accounts' || capability.data === 'driver'
          ? capability.data
          : 'operator',
      )
      if (capability.data === 'driver') {
        const [driverId, broadAccess] = await Promise.all([getMyDriverId(), getCanViewAllTransfers(partner.servicePartnerId)])
        setMyDriverId(driverId)
        setCanViewAllTransfers(broadAccess)
      }
      if (!mounted.current) return
      if (partner.kind === 'taxi_company') {
        const [transferList, driverList] = await Promise.all([listMyTransfers(), listMyDrivers()])
        if (!mounted.current) return
        setTransfers(transferList)
        setDrivers(driverList)
        const fleet = await supabase.from('partner_vehicles').select('id,label,seats,active,vehicle_type').order('label')
        setFleetReady(!fleet.error)
        if (fleet.error && !['PGRST205', '42P01'].includes(fleet.error.code))
          setError('Flotta non disponibile. Riprova più tardi.')
        setVehicles(fleet.data ?? [])
      }
      if (!mounted.current) return
      {
        const [services, bookings] = await Promise.all([
          supabase.rpc('partner_catalog'),
          supabase.rpc('partner_requests'),
        ])
        if (!mounted.current) return
        if (services.error || bookings.error) throw services.error ?? bookings.error
        const items = (services.data ?? []) as Service[]
        setCatalog(items)
        setRequests(bookings.data ?? [])
        setReservations(items.some((c) => c.module === 'dining') ? await listMyReservations() : [])
      }
    } catch (cause) {
      if (!mounted.current || cause instanceof SignedOutError) return
      if (cause instanceof NoPartnerAccountError) {
        // A pending self-registration (see SignupScreen) means the person
        // signed up but their project requires confirming their email
        // first -- signUp() gave no session back then, so
        // selfRegisterServicePartner was never actually called. This is
        // the first real session they get afterwards (right after
        // confirming and logging in), so finish it now instead of ever
        // showing "Accesso non disponibile" for a company that was never
        // actually created.
        const pending = readPendingSignup()
        if (pending) {
          try {
            await selfRegisterServicePartner(pending.name, pending.kind, pending.fullName)
          } catch {
            // Could be a genuine failure, or this same effect firing twice
            // in quick succession (React StrictMode double-invokes effects
            // in dev; nothing rules out some other double-call in
            // production either) racing two calls against
            // self_register_service_partner's own "already registered"
            // guard -- indistinguishable from here, and the harmless case
            // is common enough not to give up on first failure. Retrying
            // the load either way is the right next step: if an account
            // exists now (this call made it, or the other racing one
            // did), that retry's own getMyPartner() succeeds and clears
            // pending for real; if it genuinely never got created,
            // NoPartnerAccountError just fires again with pending still
            // in localStorage, and this exact branch runs once more.
          }
          await load()
          return
        }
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

  // A driver login sees only their own assigned transfers (RLS enforces
  // this server-side too -- see the partner_driver_role migration) -- no
  // sidebar, no other module, nothing dispatcher-level. Short-circuits
  // before tabItems/ModuleNav below, which a driver never needs.
  if (role === 'driver') {
    return (
      <div className="partner-app">
        <header className="partner-topbar">
          <div className="partner-topbar-brand">
            <img className="mark" src="/icon-192.png" alt="" width={30} height={30} />
            <div>
              <strong>Homisuite Partner</strong>
            </div>
          </div>
          <Button variant="secondary" size="sm" aria-label="Esci" title="Esci" onClick={() => void supabase.auth.signOut()}>
            <LogOut size={16} />
          </Button>
        </header>
        <main className="partner-main">
          {error ? (
            <p className="login-error" role="alert">
              {error}
            </p>
          ) : null}
          <div className="partner-subtabs">
            <button
              type="button"
              className={`partner-subtab${driverTab === 'dashboard' ? ' is-active' : ''}`}
              onClick={() => setDriverTab('dashboard')}
            >
              Panoramica
            </button>
            <button
              type="button"
              className={`partner-subtab${driverTab === 'transfer' ? ' is-active' : ''}`}
              onClick={() => setDriverTab('transfer')}
            >
              Le mie corse
            </button>
          </div>
          {!loaded ? (
            <p className="muted">Caricamento…</p>
          ) : driverTab === 'dashboard' ? (
            <DriverHome transfers={transfers ?? []} myDriverId={myDriverId} drivers={drivers} />
          ) : (
            <TransfersPanel
              transfers={transfers ?? []}
              vehicles={vehicles}
              drivers={drivers}
              onReload={load}
              isDriver
              myDriverId={myDriverId}
              canViewAllTransfers={canViewAllTransfers}
            />
          )}
        </main>
        <footer className="partner-footer">
          <img className="mark" src="/icon-192.png" alt="" width={18} height={18} />
          <span>Homisuite Partner</span>
        </footer>
      </div>
    )
  }

  const pendingCount = (reservations ?? []).filter(
    (r) => !TERMINAL_RESERVATION_STATUSES.includes(r.confirmation_status),
  ).length
  // Each togglable category needs both: the account actually runs it
  // (kind/catalog, unchanged) AND the manager hasn't hidden it from the
  // sidebar (navVisibility, defaults true -- see partner_update_nav_visibility).
  // navVisibility is briefly null only during the very first load.
  const tabItems = [
    { value: 'hub', label: 'Panoramica' },
    ...(isTaxiCompany && navVisibility?.transfer !== false
      ? [
          { value: 'transfer', label: 'Centrale Transfer' },
          ...(fleetReady ? [{ value: 'fleet', label: 'Flotta e listini' }] : []),
        ]
      : []),
    ...(catalog.some((c) => c.module === 'dining') && navVisibility?.dining !== false
      ? [
          { value: 'prenotazioni', label: `Prenotazioni${pendingCount > 0 ? ` (${pendingCount})` : ''}` },
          { value: 'calendario', label: 'Calendario' },
        ]
      : []),
    ...(['experiences', 'specials'] as const)
      .filter((m) => catalog.some((c) => c.module === m) && navVisibility?.[m] !== false)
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
    <div className="partner-app-shell">
      <aside className="partner-sidebar">
        <div className="partner-sidebar-brand">
          <img className="mark" src="/icon-192.png" alt="" width={28} height={28} />
          <div>
            <strong>Homisuite Partner</strong>
            {businessName ? <small>{businessName}</small> : null}
          </div>
        </div>
        <nav className="partner-sidebar-nav" aria-label="Sezioni area partner">
          {tabItems.map((item) => {
            const Icon = icons[item.value] ?? LayoutDashboard
            return (
              <button
                key={item.value}
                type="button"
                className={`partner-nav-item${current === item.value ? ' active' : ''}`}
                onClick={() => setTab(item.value as MainTab)}
              >
                <Icon size={18} /><span>{item.label}</span>
              </button>
            )
          })}
        </nav>
        <div className="partner-sidebar-account">
          <Button variant="secondary" size="sm" aria-label="Esci" title="Esci" onClick={() => void supabase.auth.signOut()}>
            <LogOut size={16} />
          </Button>
        </div>
      </aside>

      <div className="partner-shell-content">
      {/* Mobile only (hidden at desktop widths, see styles.css) -- the
          sidebar above replaces it once there's room for one. */}
      <header className="partner-topbar">
        <div className="partner-topbar-brand">
          <img className="mark" src="/icon-192.png" alt="" width={30} height={30} />
          <div>
            <strong>Homisuite Partner</strong>
          </div>
        </div>
        <Button variant="secondary" size="sm" aria-label="Esci" title="Esci" onClick={() => void supabase.auth.signOut()}>
          <LogOut size={16} />
        </Button>
      </header>

      <main className="partner-main">
        {error ? (
          <p className="login-error" role="alert">
            {error}
          </p>
        ) : null}

        {/* Mobile only -- same tabItems the sidebar already shows. */}
        <ModuleNav
          className="partner-mobile-modulenav"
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
          <Administration key={current} team={current === 'team'} servicePartnerId={servicePartnerId} isTaxiCompany={isTaxiCompany} drivers={drivers} businessName={businessName} />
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
            servicePartnerId={servicePartnerId}
            directoryAccess={directoryAccess}
            hotelRequests={hotelRequests}
            terms={terms}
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
          <TransfersPanel
            transfers={transfers ?? []}
            vehicles={vehicles}
            drivers={drivers}
            onReload={load}
            servicePartnerId={servicePartnerId}
            onDriversChanged={async () => setDrivers(await listMyDrivers())}
            paymentSettings={paymentSettings}
          />
        ) : current === 'prenotazioni' ? (
          <>
            <ServicesPanel catalog={catalog.filter((c) => c.module === 'dining')} requests={[]} reload={load} />
            <ReservationsPanel reservations={reservations ?? []} onReload={load} />
          </>
        ) : current === 'calendario' ? (
          <CalendarPanel reservations={reservations ?? []} />
        ) : servicePartnerId && capacity && navVisibility ? (
          <SettingsPanel
            dining={catalog.some((c) => c.module === 'dining')}
            experiences={catalog.some((c) => c.module === 'experiences')}
            specials={catalog.some((c) => c.module === 'specials')}
            isTaxiCompany={isTaxiCompany}
            servicePartnerId={servicePartnerId}
            initialCapacity={capacity}
            onCapacitySaved={setCapacity}
            navVisibility={navVisibility}
            onNavVisibilityChanged={setNavVisibility}
            businessName={businessName}
            email={email}
            kind={kind}
            drivers={isTaxiCompany ? drivers : null}
            onDriversChanged={async () => setDrivers(await listMyDrivers())}
            role={role}
            paymentSettings={paymentSettings}
            onPaymentSettingsChanged={setPaymentSettings}
          />
        ) : null}
      </main>

      <footer className="partner-footer">
        <img className="mark" src="/icon-192.png" alt="" width={18} height={18} />
        <span>Homisuite Partner</span>
      </footer>
      </div>
    </div>
  )
}
