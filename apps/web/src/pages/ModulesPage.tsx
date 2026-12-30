import { useCallback, useEffect, useMemo, useState } from 'react'
import { PageHeader, Toggle } from '@homisuite/ui'
import { BellRing, CalendarDays, CarFront, Compass, ConciergeBell, Gift, Hotel, Mail, Puzzle, Settings, UtensilsCrossed, type LucideIcon } from 'lucide-react'
import { Link } from 'react-router-dom'
import { supabase } from '../core/client'
import { useModuleRuntime } from '../core/ModuleRuntimeContext'
import { PageState } from '../components/PageState'

export type ModuleStatus = 'in_development' | 'testing' | 'beta' | 'active' | 'deprecated'

type ModuleRow = {
  id: string
  slug: string
  display_name: string
  status: ModuleStatus
  guest_facing: boolean
}

type PropertyModuleRow = {
  module_id: string
  enabled: boolean
  testing_access: boolean
  guest_enabled: boolean
}

export const MODULE_CATALOG: Record<string, { title: string; description: string; icon: LucideIcon; path: string; settingsPath?: string }> = {
  reception: {
    title: 'Reception',
    description: 'Il cruscotto operativo di front office: oggi, consegne di turno, camere, soggiorni, segnalazioni e oggetti smarriti.',
    icon: BellRing,
    path: '/reception',
  },
  guest_requests: {
    title: 'Room Request',
    description: 'Richieste ospiti, assegnazione operativa e gestione delle attività in camera.',
    icon: ConciergeBell,
    path: '/housekeeping',
  },
  housekeeping: {
    title: 'Housekeeping',
    description: 'Pulizia delle camere con checklist, manutenzione e ordini ai fornitori.',
    icon: Hotel,
    path: '/housekeeping-ops',
  },
  dining: {
    title: 'Ristorazione',
    description: 'Ristoranti, disponibilità e prenotazioni gestite dalla struttura.',
    icon: UtensilsCrossed,
    path: '/dining',
    settingsPath: '/dining?tab=impostazioni',
  },
  experiences: {
    title: 'Esperienze',
    description: 'Attività prenotabili con slot e capienza, gestite dalla struttura o da un operatore esterno.',
    icon: Compass,
    path: '/experiences',
  },
  specials: {
    title: 'Specials',
    description: 'Oggetti e servizi ordinabili per la camera, con un flusso di presa in carico e completamento.',
    icon: Gift,
    path: '/specials',
  },
  shifts: {
    title: 'Turni',
    description: 'Pianificazione dei turni, coperture e organizzazione del personale.',
    icon: CalendarDays,
    path: '/turni',
  },
  transfers: {
    title: 'Transfer',
    description: 'Organizzazione e tracciamento dei transfer e degli spostamenti degli ospiti.',
    icon: CarFront,
    path: '/transfer',
  },
  smart_inbox: {
    title: 'Smart Inbox',
    description: 'Le email degli ospiti da Outlook, con bozze di risposta preparate dall\'assistente sulle informazioni della struttura.',
    icon: Mail,
    path: '/smart-inbox',
    settingsPath: '/smart-inbox?tab=impostazioni',
  },
}

export function ModulesPage() {
  const runtime = useModuleRuntime()
  const propertyId = runtime.property?.id ?? null
  const [registered, setRegistered] = useState<ModuleRow[]>([])
  const [propertyModules, setPropertyModules] = useState<PropertyModuleRow[]>([])
  const [isPlatformAdmin, setIsPlatformAdmin] = useState(false)
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading')
  const [savingId, setSavingId] = useState<string | null>(null)
  const [toggleError, setToggleError] = useState<string | null>(null)

  const load = useCallback(async (propertyIdToLoad: string, isCancelled: () => boolean) => {
    setState('loading')
    const [modulesResult, entitlementsResult, platformAdminResult] = await Promise.all([
      supabase.from('modules').select('id, slug, display_name, status, guest_facing').order('display_name'),
      supabase.from('property_modules').select('module_id, enabled, testing_access, guest_enabled').eq('property_id', propertyIdToLoad),
      supabase.rpc('is_platform_admin'),
    ])

    if (isCancelled()) return
    if (modulesResult.error || entitlementsResult.error) {
      console.error('ModulesPage', modulesResult.error ?? entitlementsResult.error)
      setState('error')
      return
    }

    setRegistered((modulesResult.data ?? []) as ModuleRow[])
    setPropertyModules((entitlementsResult.data ?? []) as PropertyModuleRow[])
    // A failed platform-admin check (e.g. a transient network error) must
    // never grant the elevated view by accident -- default to false.
    setIsPlatformAdmin(platformAdminResult.error ? false : platformAdminResult.data === true)
    setState('ready')
  }, [])

  useEffect(() => {
    if (!propertyId) return
    let cancelled = false
    void load(propertyId, () => cancelled)
    return () => {
      cancelled = true
    }
  }, [propertyId, load])

  const enabledById = useMemo(
    () => new Map(propertyModules.map((item) => [item.module_id, item.enabled])),
    [propertyModules],
  )
  const testingAccessById = useMemo(
    () => new Map(propertyModules.map((item) => [item.module_id, item.testing_access])),
    [propertyModules],
  )
  const guestEnabledById = useMemo(
    () => new Map(propertyModules.map((item) => [item.module_id, item.guest_enabled])),
    [propertyModules],
  )
  // in_development: technical/master admins only, wherever they're working
  // from -- never surfaced to a property's own team. testing: admins plus
  // the specific properties opted in via property_modules.testing_access,
  // so a pilot property can actually try the module while everyone else
  // sees nothing change. beta/active/deprecated are unrestricted, as before.
  const visibleModules = useMemo(
    () => registered.filter((module) => {
      if (module.status === 'in_development') return isPlatformAdmin
      if (module.status === 'testing') return isPlatformAdmin || testingAccessById.get(module.id) === true
      return true
    }),
    [registered, isPlatformAdmin, testingAccessById],
  )

  async function toggleModule(moduleId: string, nextEnabled: boolean) {
    if (!propertyId) return
    setToggleError(null)
    setSavingId(moduleId)
    try {
      const { error } = await supabase.rpc('set_property_module_enabled', {
        p_property_id: propertyId,
        p_module_id: moduleId,
        p_enabled: nextEnabled,
      })
      if (error) throw error
      await Promise.all([load(propertyId, () => false), runtime.refresh()])
    } catch (cause) {
      setToggleError(cause instanceof Error ? cause.message : 'Impossibile aggiornare il modulo.')
    } finally {
      setSavingId(null)
    }
  }

  async function toggleGuestModule(moduleId: string, nextEnabled: boolean) {
    if (!propertyId) return
    setToggleError(null)
    setSavingId(moduleId)
    try {
      const { error } = await supabase.rpc('set_property_module_guest_enabled', {
        p_property_id: propertyId,
        p_module_id: moduleId,
        p_enabled: nextEnabled,
      })
      if (error) throw error
      await load(propertyId, () => false)
    } catch (cause) {
      setToggleError(cause instanceof Error ? cause.message : 'Impossibile aggiornare la visibilità per l\'app guest.')
    } finally {
      setSavingId(null)
    }
  }

  return (
    <div className="page-stack">
      <PageHeader eyebrow={runtime.property?.name} title="Moduli" description="I moduli disponibili in Homisuite e quelli attivi per questa struttura." />

      {state === 'loading' && <PageState kind="loading" title="Caricamento moduli…" />}
      {state === 'error' && (
        <PageState
          kind="error"
          title="Impossibile caricare i moduli."
          description="Riprova tra qualche istante. Se il problema continua, contatta l'assistenza."
          action={{ label: 'Riprova', onClick: () => { if (propertyId) void load(propertyId, () => false) } }}
        />
      )}

      {toggleError ? <div className="shell-alert error" role="alert">{toggleError}</div> : null}

      {state === 'ready' && (
        <section className="module-grid" data-tour="modules-list">
          {visibleModules.map((module) => {
            const meta = MODULE_CATALOG[module.slug] ?? {
              title: module.display_name,
              description: 'Modulo Homisuite.',
              icon: Puzzle,
              path: '/',
            }
            // Entitlement (this property's own property_modules row) and
            // lifecycle (the module's own rollout stage) are two different
            // questions -- a Beta module can be fully Attivo here, and an
            // Attivo module can still be Deprecato platform-wide. Kept as
            // two visually distinct labels so neither reads as the other.
            const enabled = enabledById.get(module.id) === true
            const lifecycleLabel = {
              in_development: 'In sviluppo',
              testing: 'In collaudo',
              beta: 'Beta',
              deprecated: 'Deprecato',
              active: 'Disponibile',
            }[module.status]
            const lifecycleClass = module.status === 'active'
              ? 'module-lifecycle'
              : `module-lifecycle is-${module.status.replace(/_/g, '-')}`
            const Icon = meta.icon

            return (
              <article className="module-card" key={module.id}>
                <div className="module-card-top">
                  <div className="module-icon"><Icon size={20} /></div>
                  <span className={enabled ? 'status-pill status-pill-ok' : 'status-pill'}>
                    {enabled ? 'Attivo' : 'Non attivo'}
                  </span>
                </div>
                <div>
                  <h2>{meta.title}</h2>
                  <p>{meta.description}</p>
                </div>
                <p className={lifecycleClass}>{lifecycleLabel}</p>
                <div className="module-card-footer">
                  <div className="module-card-toggles">
                    <label className="module-card-toggle">
                      <Toggle
                        checked={enabled}
                        onCheckedChange={(next) => void toggleModule(module.id, next)}
                        disabled={savingId === module.id}
                        aria-label={enabled ? `Disattiva ${meta.title}` : `Attiva ${meta.title}`}
                      />
                      <span>{enabled ? 'Attivo' : 'Non attivo'}</span>
                    </label>
                    {enabled && module.guest_facing ? (
                      <label className="module-card-toggle">
                        <Toggle
                          checked={guestEnabledById.get(module.id) ?? true}
                          onCheckedChange={(next) => void toggleGuestModule(module.id, next)}
                          disabled={savingId === module.id}
                          aria-label={`Attiva ${meta.title} in app guest`}
                        />
                        <span>Attivo in app guest</span>
                      </label>
                    ) : null}
                  </div>
                  {enabled ? (
                    <Link
                      className="module-card-settings"
                      to={meta.settingsPath ?? meta.path}
                      aria-label={`Impostazioni ${meta.title}`}
                      title={`Impostazioni ${meta.title}`}
                    >
                      <Settings size={16} />
                    </Link>
                  ) : null}
                </div>
              </article>
            )
          })}
        </section>
      )}

      <section className="attention-card">
        <div>
          <p className="eyebrow">Disponibilità</p>
          <h2>Configurazione della struttura</h2>
          <p>L'attivazione dei moduli è gestita a livello di struttura e resta separata dai permessi dei singoli membri del team.</p>
        </div>
      </section>
    </div>
  )
}
