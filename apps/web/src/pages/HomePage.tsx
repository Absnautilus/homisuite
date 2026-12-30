import { useMemo } from 'react'
import { PageHeader } from '@homisuite/ui'
import { CalendarDays, CarFront, Compass, Gift, Hotel, Mail, UtensilsCrossed } from 'lucide-react'
import { Select } from '../components/Select'
import { useModuleRuntime } from '../core/ModuleRuntimeContext'
import { useIsMobile } from '../lib/useIsMobile'
import { useTodayOperations } from './useTodayOperations'
import type { HomeTodoGroup, HomeTodoItem } from './homeAggregation'
import { ShiftStrip } from './home/ShiftStrip'
import { ServicesTable } from './home/ServicesTable'
import { TodoList } from './home/TodoList'
import { ModuleGrid, type ModuleGridEntry } from './home/ModuleGrid'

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

export function HomePage() {
  const runtime = useModuleRuntime()
  const {
    enabled, dashboard, services, todoGroups, homeError, pendingKey, errorByGroup,
    activeTaxiCompanies, handleAction, handleAssignTaxi, urgentCount, todoCount,
    housekeepingAccess, diningAccess, experiencesAccess, specialsAccess, transfersAccess,
  } = useTodayOperations()

  // Same compatibility check as the nav (see ShellLayout/useHousekeepingAccess):
  // an entitled-but-unusable module tile is a dead end, not a shortcut.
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

  const renderAssignPicker = (group: HomeTodoGroup, item: HomeTodoItem) => {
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
  }

  return (
    <div className="page-stack">
      <PageHeader
        eyebrow={runtime.property?.name}
        title="Home"
        description={isMobile ? undefined : `${todoCount} cose da fare oggi, ${urgentCount} urgenti.`}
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
          <span className="count">{todoCount}</span>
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
