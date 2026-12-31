import { ReportButton } from '@homisuite/ui'
import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, Boxes, Menu, X } from 'lucide-react'
import { Link, Navigate, NavLink, Outlet, useLocation } from 'react-router-dom'
import { useDropdownTransition } from '@homisuite/ui'
import { isSimpleModeEnabled, SIMPLE_MODE_CHANGE_EVENT } from '@homisuite/housekeeping-module'
import { isStructurePath, shellNavigation, type ShellNavItem } from '../app/navigation'
import { GENERAL_HELP_KEY } from '../content/helpContent'
import { HelpButton } from './HelpButton'
import { SimplifiedSettingsButton } from './SimplifiedSettingsButton'
import { supabase } from '../core/client'
import { useModuleRuntime } from '../core/ModuleRuntimeContext'
import { getPropertyLogoUrl } from '../core/propertyLogo'
import { useHousekeepingAccess } from '../modules/housekeeping/useHousekeepingAccess'
import { useHousekeepingCapabilities } from '../modules/housekeeping/useHousekeepingCapabilities'
import { useDiningAccess } from '../modules/dining/useDiningAccess'
import { useExperiencesAccess } from '../modules/experiences/useExperiencesAccess'
import { useSpecialsAccess } from '../modules/specials/useSpecialsAccess'
import { usePlatformAdminSelf } from '../platform/usePlatformAdminSelf'
import { LoginScreen } from './LoginScreen'
import { PageState } from './PageState'
import { PropertySwitcher } from './PropertySwitcher'
import { AccountMenu } from './AccountMenu'
import { NotificationsBell } from './NotificationsBell'

const moduleSlugByPath: Record<string, string> = {
  '/reception': 'reception',
  '/housekeeping': 'guest_requests',
  '/housekeeping-ops': 'housekeeping',
  '/dining': 'dining',
  '/experiences': 'experiences',
  '/specials': 'specials',
  '/turni': 'shifts',
  '/transfer': 'transfers',
  '/smart-inbox': 'smart_inbox',
}

// helpContent's own keys, by the same absolute-equivalent path
// effectivePathname already normalizes to (nested or not).
function helpKeyForPath(pathname: string): string {
  if (pathname === '/') return 'home'
  // Checked before the next line: '/housekeeping-ops' (the real Housekeeping
  // module) also starts with '/housekeeping', which otherwise resolves to
  // Room Request's own help content (that key's title is literally "Room
  // Request") -- no walkthrough exists yet for the new module, so this
  // falls through to the general help key instead of showing the wrong one.
  if (pathname.startsWith('/housekeeping-ops')) return GENERAL_HELP_KEY
  if (pathname.startsWith('/housekeeping')) return 'housekeeping'
  if (pathname.startsWith('/dining')) return 'dining'
  if (pathname.startsWith('/turni')) return 'turni'
  if (pathname.startsWith('/team') || pathname.startsWith('/settings/rooms') || pathname.startsWith('/settings/stays')) return 'team'
  if (pathname.startsWith('/settings')) return 'impostazioni'
  if (pathname.startsWith('/modules')) return 'moduli'
  if (pathname.startsWith('/transfer')) return 'transfer'
  if (pathname.startsWith('/smart-inbox')) return 'smart-inbox'
  return GENERAL_HELP_KEY
}

export function ShellLayout({ hidePlatformNav = false }: { hidePlatformNav?: boolean } = {}) {
  const runtime = useModuleRuntime()
  // Called unconditionally, ahead of the runtime.status early returns below,
  // to satisfy the rules of hooks -- its own loading/error states resolve to
  // "not compatible yet" and simply keep Housekeeping out of nav until known.
  const housekeepingAccess = useHousekeepingAccess()
  // Same reasoning, same three-step check, for Dining.
  const diningAccess = useDiningAccess()
  // Same reasoning again, for Experiences (a simpler two-step check -- see
  // its own resolveExperiencesAccess comment).
  const experiencesAccess = useExperiencesAccess()
  // Same reasoning again, for Specials.
  const specialsAccess = useSpecialsAccess()
  // Same reasoning again: called unconditionally so a facchino (no manage,
  // no queueManage) can be detected before the runtime.status early returns,
  // resolving to "not a facchino yet" rather than skipping the hook.
  const housekeepingCapabilities = useHousekeepingCapabilities()
  // Same unconditional-call reasoning: a Platform Admin (technical staff or
  // "admin master") with zero hotel memberships would otherwise dead-end on
  // "Nessuna struttura accessibile" just for having no property -- this
  // lets the no-property branch below send them to /admin instead, where
  // they actually work. Never checked under hidePlatformNav (the admin's
  // own operational-view reuse of this same shell): that path already has
  // a real property via PlatformOperationalRuntimeProvider, not this one.
  const platformAdminSelf = usePlatformAdminSelf()
  const location = useLocation()
  // Every shellNavigation path is absolute ('/housekeeping', '/turni', ...),
  // correct for this shell's real, root-mounted usage. Nested under Admin
  // Master's operational view (App.tsx mounts this same ShellLayout at
  // .../view), an absolute `to` would navigate clear out of that route tree
  // -- into the real top-level page, with the real ModuleRuntimeProvider's
  // own (unrelated) property, losing the operational/impersonation context
  // entirely. hidePlatformNav already marks exactly this nesting, so reusing
  // it here (rather than a second prop) keeps the two facts -- "nested" and
  // "resolve nav relatively" -- from ever disagreeing. Stripped to a
  // route-relative segment, React Router resolves it against the nearest
  // matched route in the tree instead of the raw URL, so it lands under
  // .../view regardless of nesting depth.
  const navPath = (path: string) => (hidePlatformNav ? (path === '/' ? '.' : path.slice(1)) : path)
  // Same reasoning for "which module is active right now": under nesting,
  // location.pathname carries the whole .../view/... prefix, which never
  // equals or starts with a bare '/housekeeping' -- so this mirrors
  // OperationalViewLayout's own moduleRoute derivation (the segment right
  // after /view) to get an absolute-equivalent path to match against.
  const effectivePathname = hidePlatformNav
    ? (() => {
        const viewIndex = location.pathname.indexOf('/view')
        const after = viewIndex >= 0 ? location.pathname.slice(viewIndex + '/view'.length) : ''
        return after === '' ? '/' : after
      })()
    : location.pathname
  const [drawerOpen, setDrawerOpen] = useState(false)
  const { state: drawerState, mounted: drawerMounted } = useDropdownTransition(drawerOpen, 220)
  const drawerRef = useRef<HTMLDivElement>(null)
  // A second, independent sheet -- same shape as the drawer, but scoped to
  // just the enabled modules, so switching modules on mobile doesn't mean
  // wading through Team/Partner/Impostazioni first. Its own open state and
  // focus trap, not a tab inside the drawer, so the two can't fight over
  // which content is showing when either opens.
  const [modulesOpen, setModulesOpen] = useState(false)
  const { state: modulesState, mounted: modulesMounted } = useDropdownTransition(modulesOpen, 220)
  const modulesRef = useRef<HTMLDivElement>(null)
  const enabledSlugs = new Set(runtime.entitlements.filter((item) => item.enabled).map((item) => item.slug))
  // Housekeeping needs an extra check beyond "entitled": a property can be
  // entitled without being bridged to a legacy hotel, or the current user
  // can lack an operational profile at the bridged hotel -- both are dead
  // ends once inside the module, so the nav entry stays hidden until
  // useHousekeepingAccess confirms an actually-usable profile exists.
  const modules = shellNavigation.filter((item) => {
    if (item.kind !== 'module') return false
    if (!enabledSlugs.has(moduleSlugByPath[item.path])) return false
    if (item.path === '/housekeeping') return housekeepingAccess.status === 'compatible'
    if (item.path === '/dining') return diningAccess.status === 'compatible'
    if (item.path === '/experiences') return experiencesAccess.status === 'compatible'
    if (item.path === '/specials') return specialsAccess.status === 'compatible'
    return true
  })
  const home = shellNavigation.find((item) => item.path === '/')
  const messaging = shellNavigation.find((item) => item.path === '/messaggi')
  // Hidden only under Admin Master's operational view (Fase C follow-up):
  // Team/Moduli/Impostazioni aren't wired to her authorization path (they
  // depend on an ordinary membership's own RLS visibility, which she never
  // has) -- team management for her lives in the Platform Admin console's
  // own panel instead. Always false, so every real staff member keeps
  // exactly this nav unchanged.
  const platform = hidePlatformNav ? [] : shellNavigation.filter((item) => item.kind === 'platform' && item.path !== '/' && item.path !== '/messaggi')
  const activeModule = modules.find((item) => effectivePathname === item.path || effectivePathname.startsWith(`${item.path}/`))
  // Same "which section am I in" question as activeModule, for the
  // Piattaforma pages (Team, Moduli, Partner, Impostazioni) -- so the
  // mobile header can show a real title there too, instead of only inside
  // modules. Team's own sub-pages (Camere, Soggiorni) share its sidebar
  // highlighting quirk: neither path starts with /team, so they're matched
  // explicitly, same as the sidebar's own structureActive check above.
  const activePlatform = platform.find((item) => {
    if (item.path === '/team') {
      return isStructurePath(effectivePathname)
    }
    return effectivePathname === item.path || effectivePathname.startsWith(`${item.path}/`)
  })
  const titledSection = activeModule ?? activePlatform
  // A facchino (no manage, no queue-management capability) has nothing to do
  // with the sidebar, the Moduli/Piattaforma nav or the bottom nav's other
  // module icons -- Housekeeping is the only screen they ever see, so they
  // get a bare frame around it instead of the full shell chrome.
  const isHousekeepingRoute = effectivePathname === '/housekeeping' || effectivePathname.startsWith('/housekeeping/')
  const isFacchino = isHousekeepingRoute && housekeepingCapabilities !== null
    && !housekeepingCapabilities.manage && !housekeepingCapabilities.queueManage
  // "Modalità semplice" is a per-device flag the Housekeeping module owns
  // (localStorage, toggled from inside its own minimal bar) -- this shell
  // sits above that module's React tree, so it can't read it as a normal
  // context and instead just re-checks the same storage key, live, via the
  // custom event that module fires whenever it changes.
  const [simpleModeOn, setSimpleModeOn] = useState(() => isSimpleModeEnabled())
  useEffect(() => {
    function onChange() {
      setSimpleModeOn(isSimpleModeEnabled())
    }
    window.addEventListener(SIMPLE_MODE_CHANGE_EVENT, onChange)
    window.addEventListener('storage', onChange)
    return () => {
      window.removeEventListener(SIMPLE_MODE_CHANGE_EVENT, onChange)
      window.removeEventListener('storage', onChange)
    }
  }, [])
  // Both tiers show the same bare bar (MinimalTopBar), which renders its
  // own slot for this -- see HELP_SLOT_ID in HelpButton.tsx -- so the
  // floating "?" docks there as a real flex sibling instead of floating
  // over the content.
  const helpDock = isFacchino || (isHousekeepingRoute && simpleModeOn)

  useEffect(() => {
    if (!drawerOpen) return
    const previous = document.activeElement as HTMLElement | null
    const firstButton = drawerRef.current?.querySelector<HTMLElement>('button, a[href]')
    firstButton?.focus()

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setDrawerOpen(false)
    }
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      previous?.focus()
    }
  }, [drawerOpen])

  useEffect(() => {
    if (!modulesOpen) return
    const previous = document.activeElement as HTMLElement | null
    const firstButton = modulesRef.current?.querySelector<HTMLElement>('button, a[href]')
    firstButton?.focus()

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setModulesOpen(false)
    }
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      previous?.focus()
    }
  }, [modulesOpen])

  const brandMark = <div className="brand"><img className="mark" src="/icon-192.png" alt="" width={28} height={28} /><span>Homisuite</span></div>

  if (runtime.status === 'loading') {
    // The real shell frame renders immediately -- brand mark is static, and
    // everything that depends on data we don't have yet (property, nav
    // entitlements, account) is a skeleton placeholder using the same
    // shimmer as the module-content skeleton below, rather than a blank
    // screen with just a bar and a title.
    const navSkeletonWidths = ['70%', '55%', '65%', '50%', '60%']
    return (
      <div className="app-shell">
        <aside className="sidebar">
          {brandMark}
          <div className="property-switcher-skel" aria-hidden="true">
            <span className="sidebar-skel-circle" style={{ width: 26, height: 26 }} />
            <span className="property-switcher-skel-lines">
              <span className="sidebar-skel-row" style={{ width: '78%', height: 10 }} />
              <span className="sidebar-skel-row" style={{ width: '48%', height: 8 }} />
            </span>
          </div>
          <nav className="sidebar-nav" aria-label="Navigazione principale">
            {navSkeletonWidths.map((width, index) => (
              <div className="nav-item-skel" key={index}>
                <span className="sidebar-skel-circle" style={{ width: 18, height: 18, borderRadius: 6 }} />
                <span className="sidebar-skel-row" style={{ width }} />
              </div>
            ))}
          </nav>
          <div className="sidebar-account">
            <div className="account-trigger-skel" aria-hidden="true">
              <span className="sidebar-skel-circle" style={{ width: 26, height: 26 }} />
              <span className="sidebar-skel-row" style={{ width: '55%', height: 10 }} />
            </div>
          </div>
        </aside>
        <div className="shell-content">
          <header className="mobile-header">
            <div>{brandMark}</div>
            <span className="sidebar-skel-circle mobile-header-btn-skel" aria-hidden="true" />
          </header>
          <main className="page-content"><PageState kind="loading" title="Caricamento Homisuite…" /></main>
        </div>
      </div>
    )
  }
  if (runtime.status === 'signed-out') return <LoginScreen />
  if (runtime.status === 'no-property') {
    if (!hidePlatformNav && !platformAdminSelf.checked) {
      return <PageState kind="loading" title="Caricamento…" variant="fullscreen" />
    }
    if (!hidePlatformNav && platformAdminSelf.isAdmin) {
      return <Navigate to="/admin" replace />
    }
    if (runtime.accessSuspended) {
      return <main><PageState kind="unavailable" title="Il tuo accesso è sospeso." description="Un amministratore della struttura ha sospeso il tuo account. Contattalo per riattivarlo." variant="fullscreen" /></main>
    }
    return <main><PageState kind="unavailable" title="Nessuna struttura accessibile." description="Il tuo account non è ancora collegato a nessuna struttura Homisuite." variant="fullscreen" /></main>
  }
  if (runtime.status === 'error') {
    return (
      <main>
        <PageState
          kind="error"
          title="Impossibile caricare Homisuite."
          action={{ label: 'Riprova', onClick: () => void runtime.refresh() }}
          variant="fullscreen"
        />
      </main>
    )
  }

  if (isFacchino) {
    return (
      <div className="app-shell app-shell-minimal">
        <main className="page-content"><Outlet /></main>
        {!hidePlatformNav && <ReportButton source="app" area={effectivePathname.startsWith('/housekeeping-ops') ? 'housekeeping-ops' : helpKeyForPath(effectivePathname)} send={async payload => {
          const { error } = await supabase.rpc('submit_portal_report', payload)
          return !error
        }} />}
        <HelpButton moduleKey="housekeeping" dock />
        <SimplifiedSettingsButton dock canToggleSimpleMode={false} />
      </div>
    )
  }

  const displayName = runtime.profile?.fullName ?? 'Staff'

  const renderPlatformItem = (item: ShellNavItem) => {
    // "Struttura e Team" (/team) also covers Informazioni, Camere and
    // Soggiorni (/informazioni, /settings/rooms, /settings/stays) -- NavLink's own path-prefix
    // match can't see that, since neither starts with /team.
    const structureActive = item.path === '/team' && isStructurePath(location.pathname)
    return (
      <NavLink className={({ isActive }) => `nav-item${isActive || structureActive ? ' active' : ''}`} key={item.path} to={navPath(item.path)} onClick={() => setDrawerOpen(false)}>
        <item.icon size={18} /><span>{item.label}</span>
      </NavLink>
    )
  }

  // Desktop sidebar only -- the full nav, unchanged.
  const navSections = (
    <>
      {home && (
        <NavLink className={({ isActive }) => `nav-item${isActive ? ' active' : ''}`} to={navPath(home.path)} end onClick={() => setDrawerOpen(false)}>
          <home.icon size={18} /><span>{home.label}</span>
        </NavLink>
      )}
      {messaging && (
        <NavLink className={({ isActive }) => `nav-item${isActive ? ' active' : ''}`} to={navPath(messaging.path)} onClick={() => setDrawerOpen(false)}>
          <messaging.icon size={18} /><span>{messaging.label}</span>
        </NavLink>
      )}
      <div className="nav-section-label">Moduli</div>
      {modules.map((item) => (
        <NavLink className={({ isActive }) => `nav-item${isActive ? ' active' : ''}`} key={item.path} to={navPath(item.path)} onClick={() => setDrawerOpen(false)}>
          <item.icon size={18} /><span>{item.label}</span>
        </NavLink>
      ))}
      {platform.length > 0 && <div className="nav-section-label platform">Piattaforma</div>}
      {platform.map(renderPlatformItem)}
    </>
  )

  // Mobile "Altro" drawer: Piattaforma only. Home, Messaggi and Moduli each
  // already have their own bottom-nav slot (the sheet below, and the
  // dedicated Moduli sheet) -- repeating them here would just be the same
  // destinations reachable two ways for no reason.
  const drawerPlatform = platform.filter((item) => item.path !== '/modules')
  const drawerSections = (
    <>
      {drawerPlatform.length > 0 && <div className="nav-section-label">Piattaforma</div>}
      {drawerPlatform.map(renderPlatformItem)}
    </>
  )

  const propertySwitcher = (
    <PropertySwitcher
      current={runtime.property ? { id: runtime.property.id, name: runtime.property.name } : null}
      logoUrl={getPropertyLogoUrl(supabase, runtime.property)}
      properties={runtime.properties.map((property) => ({ id: property.id, name: property.name }))}
      staffLabel={displayName}
      onSelect={(propertyId) => runtime.selectProperty(propertyId)}
    />
  )

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div data-tour="brand">{brandMark}</div>
        <div data-tour="property-switcher">{propertySwitcher}</div>
        <nav className="sidebar-nav" aria-label="Navigazione principale" data-tour="nav">{navSections}</nav>
        <div className="sidebar-account" data-tour="account"><AccountMenu name={displayName} /></div>
      </aside>
      {/* Desktop only (hidden under 920px, see styles.css) -- a top-right
          corner rather than tucked into the sidebar's account row, so it
          reads as a global utility instead of part of the account menu. */}
      <div className="desktop-notifications-corner"><NotificationsBell /></div>

      <div className="shell-content">
        {titledSection ? (
          <header className="mobile-header mobile-header-module">
            <Link to={navPath('/')} aria-label="Torna alla Home" className="mobile-back"><ArrowLeft size={19} /><span>{titledSection.label}</span></Link>
            <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              {!helpDock && <HelpButton moduleKey={helpKeyForPath(effectivePathname)} inline />}
              <NotificationsBell />
            </div>
          </header>
        ) : (
          <header className="mobile-header">
            <div>{brandMark}<small>{runtime.property?.name}</small></div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              {!helpDock && <HelpButton moduleKey={helpKeyForPath(effectivePathname)} inline />}
              <NotificationsBell />
            </div>
          </header>
        )}
        <main className="page-content"><Outlet /></main>
        {!hidePlatformNav && <ReportButton source="app" area={effectivePathname.startsWith('/housekeeping-ops') ? 'housekeeping-ops' : helpKeyForPath(effectivePathname)} send={async payload => {
          const { error } = await supabase.rpc('submit_portal_report', payload)
          return !error
        }} />}
      </div>

      {/* Always shown, module pages included -- it used to hide here, which
          left the drawer reachable only through a header hamburger that
          only the module header had. One consistent bottom nav everywhere
          means "Altro" alone is enough; no header menu button needed at
          all anymore. */}
      <nav className="mobile-nav" aria-label="Navigazione mobile">
        {[shellNavigation[0], ...(messaging ? [messaging] : [])].map((item) => (
          <NavLink className={({ isActive }) => `mobile-nav-item${isActive ? ' active' : ''}`} key={item.path} to={navPath(item.path)}>
            <item.icon size={19} /><span>{item.label}</span>
          </NavLink>
        ))}
        {/* A fixed icon with one fixed meaning -- "see your modules" --
            rather than a shortcut to one arbitrary module (static, often
            wrong) or whichever one you're currently in (dynamic, changes
            under your thumb). One extra tap into the sheet below, but
            never a guess. */}
        <button
          type="button"
          className={`mobile-nav-item${modulesOpen ? ' active' : ''}`}
          onClick={() => setModulesOpen(true)}
        >
          <Boxes size={19} /><span>Moduli</span>
        </button>
        <button
          type="button"
          className={`mobile-nav-item${drawerOpen ? ' active' : ''}`}
          onClick={() => setDrawerOpen(true)}
        >
          <Menu size={19} /><span>Altro</span>
        </button>
      </nav>

      {modulesMounted && (
        <div className={`drawer-scrim${modulesState === 'open' ? ' is-open' : ''}`} onClick={() => setModulesOpen(false)}>
          <div ref={modulesRef} className={`drawer-panel${modulesState === 'open' ? ' is-open' : ''}`} onClick={(event) => event.stopPropagation()} role="dialog" aria-modal="true" aria-label="Moduli">
            <div className="drawer-header">
              <strong>Moduli</strong>
              <button type="button" aria-label="Chiudi" onClick={() => setModulesOpen(false)}><X size={20} /></button>
            </div>
            <nav className="sidebar-nav" aria-label="Moduli">
              {modules.map((item) => (
                <NavLink className={({ isActive }) => `nav-item${isActive ? ' active' : ''}`} key={item.path} to={navPath(item.path)} onClick={() => setModulesOpen(false)}>
                  <item.icon size={18} /><span>{item.label}</span>
                </NavLink>
              ))}
            </nav>
          </div>
        </div>
      )}

      {drawerMounted && (
        <div className={`drawer-scrim${drawerState === 'open' ? ' is-open' : ''}`} onClick={() => setDrawerOpen(false)}>
          <div ref={drawerRef} className={`drawer-panel${drawerState === 'open' ? ' is-open' : ''}`} onClick={(event) => event.stopPropagation()} role="dialog" aria-modal="true" aria-label="Menu">
            <div className="drawer-header">
              {brandMark}
              <button type="button" aria-label="Chiudi menu" onClick={() => setDrawerOpen(false)}><X size={20} /></button>
            </div>
            {propertySwitcher}
            <nav className="sidebar-nav" aria-label="Navigazione principale">{drawerSections}</nav>
            <div className="drawer-account"><AccountMenu name={displayName} /></div>
          </div>
        </div>
      )}

      {helpDock
        ? <HelpButton moduleKey={helpKeyForPath(effectivePathname)} dock />
        /* Desktop's own floating circle (hidden under 920px in CSS) -- the
           mobile headers above already carry their own inline instance,
           so this one only ever shows up once, on the wide layout. */
        : <HelpButton moduleKey={helpKeyForPath(effectivePathname)} />}
      <SimplifiedSettingsButton dock={helpDock} canToggleSimpleMode={!isFacchino} />
    </div>
  )
}
