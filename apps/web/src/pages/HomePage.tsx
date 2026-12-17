import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { PageHeader } from '@homisuite/ui'
import { CalendarDays, CarFront, Compass, Gift, Hotel, Mail, UtensilsCrossed } from 'lucide-react'
import { supabase } from '../core/client'
import { Select } from '../components/Select'
import { useModuleRuntime } from '../core/ModuleRuntimeContext'
import { useHousekeepingAccess } from '../modules/housekeeping/useHousekeepingAccess'
import { useDiningAccess } from '../modules/dining/useDiningAccess'
import { useExperiencesAccess } from '../modules/experiences/useExperiencesAccess'
import { useSpecialsAccess } from '../modules/specials/useSpecialsAccess'
import { useTransfersAccess } from '../modules/transfers/useTransfersAccess'
import { useIsMobile } from '../lib/useIsMobile'
import { loadHomeDashboard, type HomeDashboardData } from './homeDashboard'
import {
  claimGuestRequestForHome, loadHomeServices, loadHomeTodo,
  type HomeAggregationContext, type HomeModuleSlug, type HomeServiceItem, type HomeTodoGroup, type HomeTodoItem,
} from './homeAggregation'
import { ShiftStrip } from './home/ShiftStrip'
import { ServicesTable } from './home/ServicesTable'
import { TodoList } from './home/TodoList'
import { ModuleGrid, type ModuleGridEntry } from './home/ModuleGrid'
import {
  acceptRequest as acceptTransferRequest, assignTaxiCompany, listActiveTaxiCompaniesForHotel,
  type ActiveTaxiCompany,
} from '../modules/transfers/api'
import { updateReservation as updateDiningReservation } from '../modules/dining/api'
import { confirmExperienceReservation } from '../modules/experiences/api'
import { claimOrder as claimSpecialOrder } from '../modules/specials/api'

const moduleCatalog: ModuleGridEntry[] = [
  { slug: 'guest_requests', title: 'Room Request', description: 'Richieste ospiti e operatività camere.', path: '/housekeeping', icon: Hotel },
  { slug: 'dining', title: 'Ristorazione', description: 'Ristoranti convenzionati e prenotazioni.', path: '/dining', icon: UtensilsCrossed },
  { slug: 'experiences', title: 'Esperienze', description: 'Attività prenotabili con slot e capienza.', path: '/experiences', icon: Compass },
  { slug: 'specials', title: 'Specials', description: 'Oggetti e servizi ordinabili per la camera.', path: '/specials', icon: Gift },
  { slug: 'shifts', title: 'Turni', description: 'Pianificazione e copertura dei turni.', path: '/turni', icon: CalendarDays },
  { slug: 'transfers', title: 'Transfer', description: 'Gestione transfer e spostamenti ospiti.', path: '/transfer', icon: CarFront },
  { slug: 'smart_inbox', title: 'Smart Inbox', description: 'Email degli ospiti con bozze di risposta pronte.', path: '/smart-inbox', icon: Mail },
]

// "Lunedì 22 settembre 2026" -- Intl gives it lowercase, capitalized to
// match how a date reads as a heading rather than mid-sentence.
function formatTodayItalian(date: Date): string {
  const formatted = new Intl.DateTimeFormat('it-IT', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(date)
  return formatted.charAt(0).toUpperCase() + formatted.slice(1)
}

// Supabase/PostgREST errors are plain {message, details, hint, code} objects,
// not Error instances -- `String(cause)` on one of those gives the useless
// "[object Object]", same trap every module's own useXAccess hook already
// guards against (see e.g. useSpecialsAccess's own errorMessage).
function errorMessage(cause: unknown): string {
  if (cause instanceof Error) return cause.message
  if (cause && typeof cause === 'object') {
    const candidate = cause as { code?: unknown; message?: unknown; details?: unknown; hint?: unknown }
    const parts = [candidate.code, candidate.message, candidate.details, candidate.hint]
      .filter((value): value is string => typeof value === 'string' && value.trim().length > 0)
    if (parts.length > 0) return parts.join(' · ')
  }
  return String(cause)
}

function readableHomeActionError(cause: unknown): string {
  const message = errorMessage(cause)
  if (message === 'no_housekeeping_staff_profile') return 'Non hai un profilo operativo Room Request per questa struttura.'
  if (message === 'already_claimed') return 'Qualcun altro l’ha già presa in carico.'
  if (message.includes('affected no rows')) return 'Non più disponibile -- probabilmente già gestita da qualcun altro.'
  return message
}

export function HomePage() {
  const runtime = useModuleRuntime()
  // Same compatibility check as the nav (see ShellLayout/useHousekeepingAccess):
  // an entitled-but-unusable module tile is a dead end, not a shortcut --
  // and the same hotelId each access hook resolves is what the aggregation
  // below queries every module's own table with.
  const housekeepingAccess = useHousekeepingAccess()
  const diningAccess = useDiningAccess()
  const experiencesAccess = useExperiencesAccess()
  const specialsAccess = useSpecialsAccess()
  const transfersAccess = useTransfersAccess()
  const enabled = useMemo(
    () => new Set(runtime.entitlements.filter((item) => item.enabled).map((item) => item.slug)),
    [runtime.entitlements],
  )
  const modules = useMemo(() => moduleCatalog.filter((module) => {
    if (!enabled.has(module.slug)) return false
    if (module.slug === 'guest_requests') return housekeepingAccess.status === 'compatible'
    if (module.slug === 'dining') return diningAccess.status === 'compatible'
    if (module.slug === 'experiences') return experiencesAccess.status === 'compatible'
    if (module.slug === 'specials') return specialsAccess.status === 'compatible'
    if (module.slug === 'transfers') return transfersAccess.status === 'compatible'
    return true
  }), [enabled, housekeepingAccess, diningAccess, experiencesAccess, specialsAccess, transfersAccess])
  const today = useMemo(() => formatTodayItalian(new Date()), [])
  const isMobile = useIsMobile()
  // moduleCatalog's paths are absolute ('/housekeeping', ...), correct for
  // this page's real, root-mounted usage. Mounted under Admin Master's
  // operational view instead (App.tsx renders this same HomePage at
  // .../view, via ShellLayout's own index route), an absolute `to` would
  // navigate clear out of that nested route tree -- into the real top-level
  // /housekeeping, under the real ModuleRuntimeProvider's own (unrelated)
  // identity, losing the operational/impersonation context entirely. See
  // ShellLayout's own navPath/hidePlatformNav for the same guard. Only used
  // for the module grid's own <Link>s -- the "apri nel modulo" icons in
  // Servizi/Da fare open in a NEW TAB instead, which always starts a fresh,
  // non-impersonated session regardless, so those always use the real root
  // path (see homeAggregation.ts's HOME_MODULE_PATH).
  const navPath = (path: string) => (runtime.isPlatformOperationalView ? path.slice(1) : path)

  // Personalized "today" row -- only when Turni is enabled and this signed-in
  // account is actually staffed in it (an owner/admin-only login isn't, and
  // simply sees no row, not an empty one). Never blocks the rest of the
  // page: a failure here just leaves `dashboard` null.
  const [dashboard, setDashboard] = useState<HomeDashboardData | null>(null)
  useEffect(() => {
    if (!runtime.property?.id || !enabled.has('shifts')) { setDashboard(null); return }
    let cancelled = false
    loadHomeDashboard(supabase, runtime.property.id)
      .then((result) => { if (!cancelled) setDashboard(result) })
      .catch(() => { if (!cancelled) setDashboard(null) })
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runtime.property?.id])

  // Whether this account may actually act on each module's own queue from
  // here -- resolved once per property, same shape as every module gate's
  // own canManage check. A group whose module isn't permitted still shows
  // (so Home stays a complete "what's happening today" picture), just
  // without the quick-action button that would otherwise just fail.
  const [canManage, setCanManage] = useState({ transfers: false, dining: false, experiences: false, specials: false, shiftsRequests: false })
  useEffect(() => {
    if (!runtime.property?.id) return
    let cancelled = false
    Promise.all([
      runtime.hasPermission('transfers.manage'),
      runtime.hasPermission('dining.manage'),
      runtime.hasPermission('experiences.manage'),
      runtime.hasPermission('specials.manage'),
      runtime.hasPermission('shifts.requests.manage'),
    ])
      .then(([transfers, dining, experiences, specials, shiftsRequests]) => {
        if (!cancelled) setCanManage({ transfers, dining, experiences, specials, shiftsRequests })
      })
      .catch(() => {
        if (!cancelled) setCanManage({ transfers: false, dining: false, experiences: false, specials: false, shiftsRequests: false })
      })
    return () => { cancelled = true }
  }, [runtime.property?.id, runtime.hasPermission])

  const hotelIds = useMemo(() => ({
    guestRequests: housekeepingAccess.status === 'compatible' ? housekeepingAccess.hotelId : null,
    transfers: transfersAccess.status === 'compatible' ? transfersAccess.hotelId : null,
    dining: diningAccess.status === 'compatible' ? diningAccess.hotelId : null,
    experiences: experiencesAccess.status === 'compatible' ? experiencesAccess.hotelId : null,
    specials: specialsAccess.status === 'compatible' ? specialsAccess.hotelId : null,
  }), [housekeepingAccess, transfersAccess, diningAccess, experiencesAccess, specialsAccess])

  const [services, setServices] = useState<HomeServiceItem[]>([])
  const [todoGroups, setTodoGroups] = useState<HomeTodoGroup[]>([])
  const [homeError, setHomeError] = useState<string | null>(null)
  // Each of the 5 access hooks above settles independently, so this effect
  // re-fires several times in quick succession as hotelIds/enabled fill in --
  // an earlier, slower call finishing after a later, faster one must not
  // clobber its result (or its error) with stale data. Bumped at the start
  // of every call; a call only commits its outcome if it's still the latest
  // one in flight when it finishes.
  const reloadToken = useRef(0)

  const reloadHome = useCallback(async () => {
    const token = ++reloadToken.current
    const enabledSlugs = new Set<HomeModuleSlug>()
    const slugByHotelKey: [HomeModuleSlug, string | null][] = [
      ['guest_requests', hotelIds.guestRequests],
      ['transfers', hotelIds.transfers],
      ['dining', hotelIds.dining],
      ['experiences', hotelIds.experiences],
      ['specials', hotelIds.specials],
    ]
    for (const [slug, hotelId] of slugByHotelKey) {
      if (enabled.has(slug) && hotelId) enabledSlugs.add(slug)
    }
    if (enabledSlugs.size === 0 && !enabled.has('smart_inbox')) {
      if (token === reloadToken.current) {
        setServices([])
        setTodoGroups([])
      }
      return
    }
    try {
      const ctx: HomeAggregationContext = { hotelIds, enabled: enabledSlugs }
      const nextServices = await loadHomeServices(supabase, ctx)
      const nextTodo = await loadHomeTodo(supabase, ctx, nextServices, {
        propertyId: runtime.property?.id ?? null,
        includeSmartInbox: enabled.has('smart_inbox'),
        includeVacations: enabled.has('shifts') && canManage.shiftsRequests,
      })
      const gated = nextTodo.map((group) => {
        if (!group.actionKind) return group
        const permitted =
          group.module === 'transfers' ? canManage.transfers
          : group.module === 'dining' ? canManage.dining
          : group.module === 'experiences' ? canManage.experiences
          : group.module === 'specials' ? canManage.specials
          : group.module === 'guest_requests' ? housekeepingAccess.status === 'compatible'
          : false
        return permitted ? group : { ...group, actionKind: null, actionLabel: null }
      })
      if (token !== reloadToken.current) return
      setHomeError(null)
      setServices(nextServices)
      setTodoGroups(gated)
    } catch (cause) {
      if (token !== reloadToken.current) return
      setHomeError(errorMessage(cause))
    }
  }, [enabled, hotelIds, runtime.property?.id, canManage, housekeepingAccess.status])

  useEffect(() => { void reloadHome() }, [reloadHome])

  const [activeTaxiCompanies, setActiveTaxiCompanies] = useState<ActiveTaxiCompany[]>([])
  useEffect(() => {
    if (!hotelIds.transfers) { setActiveTaxiCompanies([]); return }
    let cancelled = false
    listActiveTaxiCompaniesForHotel(supabase, hotelIds.transfers)
      .then((list) => { if (!cancelled) setActiveTaxiCompanies(list) })
      .catch(() => { if (!cancelled) setActiveTaxiCompanies([]) })
    return () => { cancelled = true }
  }, [hotelIds.transfers])

  const [pendingKey, setPendingKey] = useState<string | null>(null)
  const [errorByGroup, setErrorByGroup] = useState<Record<string, string>>({})

  const removeItem = useCallback((groupKey: string, itemId: string) => {
    setTodoGroups((current) => current
      .map((group) => (group.key === groupKey ? { ...group, items: group.items.filter((item) => item.id !== itemId) } : group))
      .filter((group) => group.items.length > 0))
    setServices((current) => current.filter((item) => item.id !== itemId))
  }, [])

  const handleAction = useCallback(async (group: HomeTodoGroup, item: HomeTodoItem) => {
    const key = `${group.key}:${item.id}`
    setPendingKey(key)
    setErrorByGroup((current) => {
      if (!(group.key in current)) return current
      const next = { ...current }
      delete next[group.key]
      return next
    })
    try {
      switch (group.actionKind) {
        case 'claim_guest_request': {
          if (!hotelIds.guestRequests || !runtime.session?.user.id) throw new Error('Sessione non disponibile.')
          await claimGuestRequestForHome(supabase, item.id, hotelIds.guestRequests, runtime.session.user.id)
          break
        }
        case 'claim_special_order':
          await claimSpecialOrder(supabase, item.id, runtime.profile?.id ?? null)
          break
        case 'accept_transfer_request':
          await acceptTransferRequest(supabase, item.id)
          break
        case 'confirm_dining':
          await updateDiningReservation(supabase, item.id, { confirmation_status: 'confirmed' })
          break
        case 'confirm_experience':
          await confirmExperienceReservation(supabase, item.id, 'confirmed', null)
          break
        default:
          return
      }
      removeItem(group.key, item.id)
    } catch (cause) {
      setErrorByGroup((current) => ({ ...current, [group.key]: readableHomeActionError(cause) }))
    } finally {
      setPendingKey(null)
    }
  }, [hotelIds.guestRequests, runtime.session, runtime.profile, removeItem])

  const handleAssignTaxi = useCallback(async (group: HomeTodoGroup, item: HomeTodoItem, taxiCompanyId: string) => {
    if (!taxiCompanyId) return
    setPendingKey(`${group.key}:${item.id}`)
    try {
      await assignTaxiCompany(supabase, item.id, taxiCompanyId)
      removeItem(group.key, item.id)
    } catch (cause) {
      setErrorByGroup((current) => ({ ...current, [group.key]: errorMessage(cause) }))
    } finally {
      setPendingKey(null)
    }
  }, [removeItem])

  const renderAssignPicker = useCallback((group: HomeTodoGroup, item: HomeTodoItem) => {
    if (group.actionKind !== 'assign_transfer_taxi') return null
    return (
      <Select
        id={`home-assign-taxi-${item.id}`}
        name="assign_taxi"
        value=""
        onChange={(value) => void handleAssignTaxi(group, item, value)}
        disabled={pendingKey === `${group.key}:${item.id}`}
      >
        <option value="">Assegna…</option>
        {activeTaxiCompanies.map((company) => <option key={company.id} value={company.id}>{company.name}</option>)}
      </Select>
    )
  }, [activeTaxiCompanies, pendingKey, handleAssignTaxi])

  const urgentCount = todoGroups.filter((group) => group.urgent).reduce((sum, group) => sum + group.items.length, 0)

  return (
    <div className="page-stack">
      <PageHeader
        eyebrow={runtime.property?.name}
        title="Home"
        description={isMobile ? undefined : `${todoGroups.reduce((sum, g) => sum + g.items.length, 0)} cose da fare oggi, ${urgentCount} urgenti.`}
        actions={
          <div className="home-today">
            <p className="home-today-date">{today}</p>
            <p className="home-today-greeting">Buon lavoro!</p>
          </div>
        }
      />

      {homeError ? <div className="shell-alert error" role="alert">{homeError}</div> : null}

      {dashboard ? <ShiftStrip dashboard={dashboard} /> : null}

      {modules.some((m) => ['guest_requests', 'transfers', 'dining', 'experiences', 'specials'].includes(m.slug)) ? (
        <div style={{ marginTop: dashboard ? 16 : 0 }}>
          <ServicesTable items={services} />
        </div>
      ) : null}

      <div className="shell-card home-todo-card" style={{ marginTop: 16 }}>
        <div className="home-todo-head">
          <h2>Da fare oggi</h2>
          <span className="count">{todoGroups.reduce((sum, g) => sum + g.items.length, 0)}</span>
        </div>
        <TodoList
          groups={todoGroups}
          pendingKey={pendingKey}
          errorByGroup={errorByGroup}
          onAction={(group, item) => void handleAction(group, item)}
          renderCustomAction={renderAssignPicker}
        />
      </div>

      <div data-tour="module-grid" style={{ marginTop: 16 }}>
        <ModuleGrid modules={modules} todoGroups={todoGroups} navPath={navPath} />
      </div>
    </div>
  )
}
