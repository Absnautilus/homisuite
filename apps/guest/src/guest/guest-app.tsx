import { useEffect, useState, type ReactNode } from 'react'
import { ArrowLeft, Boxes, Car, Compass, Gift, Sparkles, UtensilsCrossed, type LucideIcon } from 'lucide-react'
import { PublicHeader } from '@/components/public-header'
import { SectionCard } from '@/components/section-card'
import { brandColorStyle } from '@/lib/brand-color'
import { cn } from '@/lib/cn'
import { clearGuestToken, getGuestToken, setGuestToken } from '@/lib/guest-token'
import { getHotelId } from '@/lib/env'
import {
  fetchAvailableModules,
  getHotelLogoUrl,
  getStayInfo,
  isInvalidSessionError,
  listMyRequests,
  resolveHotelFromSlug,
  type AvailableModule,
  type StayInfo,
} from '@/lib/guest-api'
import { useLocale } from '@/lib/i18n/locale-context'
import type { TranslationKey } from '@/lib/i18n/dictionaries'
import { LoginScreen } from '@/guest/login-screen'
import { RequestFlow } from '@/guest/request-flow'
import { StatusList } from '@/guest/status-list'
import { BrandedInfoBand, ContactsCard, DndToggleCard } from '@/guest/greeting'
import { DiningFlow } from '@/guest/dining-flow'
import { DiningMyReservations } from '@/guest/dining-my-reservations'
import { ExperiencesFlow } from '@/guest/experiences-flow'
import { ExperiencesMyReservations } from '@/guest/experiences-my-reservations'
import { SpecialsFlow } from '@/guest/specials-flow'
import { SpecialsMyOrders } from '@/guest/specials-my-orders'
import { ServicesRecap } from '@/guest/services-recap'
import { PreArrivalConfirmation, PreArrivalTransferForm } from '@/guest/pre-arrival-screen'

type Tab = 'new' | 'status'
type DiningTab = 'discover' | 'mine'
type ExperiencesTab = 'discover' | 'mine'
type SpecialsTab = 'discover' | 'mine'

// Every guest-facing module needs a directory label/icon here --
// 'guest_requests' (Housekeeping) was the only one that existed until
// 'dining' (Ristorazione, see 20260918100000_dining_module -- it was
// already registered guest_facing=true, just never surfaced here).
// modules.display_name is a Core-level, English, admin-facing label (e.g.
// "Guest Requests"), not meant for the guest UI, hence this lookup instead
// of using it directly. 'experiences' and 'specials' won't actually appear
// here until their module rows leave status='in_development'
// (guest_available_modules excludes that status outright -- see
// 20261207120000_experiences_module's/20261207130000_specials_module's own
// reasoning for starting there, backend-only, no UI yet).
const CURRENT_YEAR = String(new Date().getFullYear())

const MODULE_LABELS: Partial<Record<string, TranslationKey>> = {
  guest_requests: 'directory.housekeeping',
  dining: 'directory.dining',
  experiences: 'directory.experiences',
  specials: 'directory.specials',
  transfers: 'directory.transfers',
}
const MODULE_DESCRIPTIONS: Partial<Record<string, TranslationKey>> = {
  guest_requests: 'directory.housekeepingDescription',
  dining: 'directory.diningDescription',
  experiences: 'directory.experiencesDescription',
  specials: 'directory.specialsDescription',
  transfers: 'directory.transfersDescription',
}
const MODULE_ICONS: Partial<Record<string, LucideIcon>> = {
  guest_requests: Sparkles,
  dining: UtensilsCrossed,
  experiences: Compass,
  specials: Gift,
  transfers: Car,
}

export function GuestApp() {
  const { t } = useLocale()
  const [token, setToken] = useState<string | null>(() => getGuestToken())
  // a token surviving in localStorage doesn't mean the stay is still valid
  // (checked out, cancelled, expired) — confirm before showing anything,
  // rather than waiting for the first write to fail
  const [checked, setChecked] = useState(false)
  const [stay, setStay] = useState<StayInfo | null>(null)
  const [tab, setTab] = useState<Tab>('new')
  const [diningTab, setDiningTab] = useState<DiningTab>('discover')
  const [experiencesTab, setExperiencesTab] = useState<ExperiencesTab>('discover')
  const [specialsTab, setSpecialsTab] = useState<SpecialsTab>('discover')
  const [refreshKey, setRefreshKey] = useState(0)
  // Runs once per page load regardless of an existing token: the hotel id
  // resolved from the URL slug is cached in memory only (lib/env.ts), which
  // a fresh load always starts empty, even for a returning guest whose
  // token/hotel id both already live in localStorage.
  const [hotelResolved, setHotelResolved] = useState<boolean | null>(null)
  // First step toward guest.homisuite.com being a real per-hotel directory
  // of services instead of a single hardcoded Housekeeping flow (see
  // guest_available_modules). null = still loading; [] = the hotel has no
  // guest-facing module enabled at all. A single entry used to auto-select
  // itself to skip a "pointless" one-tile screen, but that left a guest
  // with no way back to anything once inside the module -- the directory
  // (one tile or many) is always the first screen now, so there's always
  // somewhere to return to.
  const [availableModules, setAvailableModules] = useState<AvailableModule[] | null>(null)
  const [selectedModuleSlug, setSelectedModuleSlug] = useState<string | null>(null)
  // Transfer has no "discover"/"mine" flow of its own (see
  // MODULE_DESCRIPTIONS' own comment) -- just the same no-stay request
  // form/confirmation pre-arrival already uses. null while the form is
  // showing; set once a request is submitted, to switch to its
  // confirmation screen instead.
  const [transferRequestId, setTransferRequestId] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    resolveHotelFromSlug().then((ok) => {
      if (!cancelled) setHotelResolved(ok)
    })
    return () => {
      cancelled = true
    }
  }, [])

  function onSessionExpired() {
    clearGuestToken()
    setToken(null)
    setStay(null)
    setChecked(true)
  }

  function onLogout() {
    clearGuestToken()
    setToken(null)
    setStay(null)
    setTab('new')
    setAvailableModules(null)
    setSelectedModuleSlug(null)
  }

  // Gated on hotelResolved, not just token -- same race this guards
  // against as the fetchAvailableModules effect below, plus the actual
  // reason it's needed here: comparing the stay's own hotel_id against
  // the currently resolved one requires that resolution to have already
  // happened.
  useEffect(() => {
    if (!token) {
      setChecked(true)
      return
    }
    if (hotelResolved !== true) return
    let cancelled = false
    listMyRequests(token)
      .then(() => {
        if (cancelled) return
        getStayInfo(token).then((info) => {
          if (cancelled) return
          // A token that's still valid, but for a DIFFERENT hotel than the
          // one currently resolved (a stale login from an earlier stay
          // elsewhere, or a bare-origin visit falling back to a stored
          // hotel id) -- treat it the same as an expired/invalid session
          // rather than showing this hotel's directory under someone
          // else's stay. See this migration's own header:
          // 20270101140000_guest_stay_info_hotel_id.sql.
          if (info && info.hotel_id !== getHotelId()) {
            onSessionExpired()
            return
          }
          setChecked(true)
          setStay(info)
        })
      })
      .catch((err) => {
        if (cancelled) return
        if (isInvalidSessionError(err)) {
          onSessionExpired()
        } else {
          // a transient/network error shouldn't log the guest out — let them in,
          // individual actions will surface their own errors if it's really down
          setChecked(true)
        }
      })
    return () => {
      cancelled = true
    }
  }, [token, hotelResolved])

  // Hotel-scoped, not stay-scoped -- fetched as soon as there's a session,
  // independently of the stay info request above.
  //
  // Gated on hotelResolved === true, not just token: on a reload with an
  // already-stored token, this effect and the slug-resolution effect above
  // both fire from a cold start, and getHotelId() (which fetchAvailableModules
  // calls first) throws until resolveHotelFromSlug's own request finishes
  // populating it -- that throw landed here as a "transient failure" and
  // silently fell back to Housekeeping-only, hiding every other module
  // until the next reload happened to win the race the other way.
  useEffect(() => {
    if (!token || hotelResolved !== true) return
    let cancelled = false
    fetchAvailableModules()
      .then((modules) => {
        if (cancelled) return
        // guest_available_modules reads modules.guest_facing, a general
        // admin toggle (Platform > Moduli) that says nothing about whether
        // THIS directory actually knows how to render that module's own
        // discover/mine flow -- Transfer and Smart Inbox are both flagged
        // guest_facing for reasons of their own (Transfer's is its
        // no-login pre-arrival request intake; see
        // 20261207140000_transfers_module_step1.sql's own header) with no
        // directory tile built here at all. Selecting one left the guest
        // on a dead end: an empty "I nostri servizi" card and no way back,
        // since the big if/else below has no branch for an unrecognized
        // slug. Only ever show/select the ones this file's own
        // MODULE_LABELS actually covers.
        setAvailableModules(modules.filter((m) => m.slug in MODULE_LABELS))
      })
      .catch(() => {
        // A genuinely transient failure here shouldn't strand the guest on
        // a spinner forever -- fall back to Housekeeping, the one module
        // that has always existed, same as before this mechanism did.
        if (!cancelled) {
          setAvailableModules([])
          setSelectedModuleSlug('guest_requests')
        }
      })
    return () => {
      cancelled = true
    }
  }, [token, hotelResolved])

  if (!checked || hotelResolved === null) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <div className="h-7 w-7 animate-spin rounded-full border-3 border-line-strong border-t-accent" />
      </div>
    )
  }

  if (!hotelResolved) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background px-4">
        <p className="max-w-sm text-center text-sm text-muted">{t('login.invalidLink')}</p>
      </div>
    )
  }

  if (!token) {
    return (
      <LoginScreen
        onSuccess={(newToken) => {
          setGuestToken(newToken)
          setToken(newToken)
          setChecked(true)
        }}
      />
    )
  }

  return (
    <div className="min-h-screen bg-surface-2 pb-10" style={stay ? brandColorStyle(stay) : undefined}>
      <PublicHeader onLogout={onLogout} hotelName={stay?.hotel_name} logoUrl={stay && getHotelLogoUrl(stay)} brandColor={stay?.hotel_brand_color} />
      <div className="mx-auto max-w-xl space-y-3 px-4 pt-4">
        {stay && <BrandedInfoBand stay={stay} />}
        {stay && token && (
          <DndToggleCard
            token={token}
            stay={stay}
            onChanged={(next) => setStay((prev) => (prev ? { ...prev, do_not_disturb: next } : prev))}
          />
        )}

        {selectedModuleSlug === null && availableModules && availableModules.length > 0 && (
          <ServicesRecap
            token={token}
            availableModuleSlugs={availableModules.map((m) => m.slug)}
            onOpen={(slug) => {
              setSelectedModuleSlug(slug)
              if (slug === 'dining') setDiningTab('mine')
              else if (slug === 'experiences') setExperiencesTab('mine')
              else if (slug === 'specials') setSpecialsTab('mine')
              else if (slug === 'guest_requests') setTab('status')
            }}
          />
        )}

        <SectionCard title={t('directory.title')}>
          {selectedModuleSlug === 'guest_requests' ? (
            <ModuleHeading slug="guest_requests" onBack={() => setSelectedModuleSlug(null)}>
              <div className="mb-5 flex gap-1 rounded-md bg-surface-2 p-1">
                <TabButton active={tab === 'new'} onClick={() => setTab('new')}>
                  {t('tabs.new')}
                </TabButton>
                <TabButton active={tab === 'status'} onClick={() => setTab('status')}>
                  {t('tabs.status')}
                </TabButton>
              </div>

              {tab === 'new' ? (
                <RequestFlow
                  token={token}
                  onSessionExpired={onSessionExpired}
                  onCreated={() => {
                    setRefreshKey((k) => k + 1)
                    setTab('status')
                  }}
                />
              ) : (
                <StatusList token={token} refreshKey={refreshKey} onSessionExpired={onSessionExpired} />
              )}
            </ModuleHeading>
          ) : selectedModuleSlug === 'dining' ? (
            <ModuleHeading slug="dining" onBack={() => setSelectedModuleSlug(null)}>
              <div className="mb-5 flex gap-1 rounded-md bg-surface-2 p-1">
                <TabButton active={diningTab === 'discover'} onClick={() => setDiningTab('discover')}>
                  {t('dining.tabDiscover')}
                </TabButton>
                <TabButton active={diningTab === 'mine'} onClick={() => setDiningTab('mine')}>
                  {t('dining.tabMine')}
                </TabButton>
              </div>
              {diningTab === 'discover' ? (
                <DiningFlow token={token} timezone={stay?.hotel_timezone ?? 'UTC'} onSessionExpired={onSessionExpired} />
              ) : (
                <DiningMyReservations token={token} onSessionExpired={onSessionExpired} />
              )}
            </ModuleHeading>
          ) : selectedModuleSlug === 'experiences' ? (
            <ModuleHeading slug="experiences" onBack={() => setSelectedModuleSlug(null)}>
              <div className="mb-5 flex gap-1 rounded-md bg-surface-2 p-1">
                <TabButton active={experiencesTab === 'discover'} onClick={() => setExperiencesTab('discover')}>
                  {t('experiences.tabDiscover')}
                </TabButton>
                <TabButton active={experiencesTab === 'mine'} onClick={() => setExperiencesTab('mine')}>
                  {t('experiences.tabMine')}
                </TabButton>
              </div>
              {experiencesTab === 'discover' ? (
                <ExperiencesFlow token={token} onSessionExpired={onSessionExpired} />
              ) : (
                <ExperiencesMyReservations token={token} onSessionExpired={onSessionExpired} />
              )}
            </ModuleHeading>
          ) : selectedModuleSlug === 'specials' ? (
            <ModuleHeading slug="specials" onBack={() => setSelectedModuleSlug(null)}>
              <div className="mb-5 flex gap-1 rounded-md bg-surface-2 p-1">
                <TabButton active={specialsTab === 'discover'} onClick={() => setSpecialsTab('discover')}>
                  {t('specials.tabDiscover')}
                </TabButton>
                <TabButton active={specialsTab === 'mine'} onClick={() => setSpecialsTab('mine')}>
                  {t('specials.tabMine')}
                </TabButton>
              </div>
              {specialsTab === 'discover' ? (
                <SpecialsFlow token={token} onSessionExpired={onSessionExpired} />
              ) : (
                <SpecialsMyOrders token={token} onSessionExpired={onSessionExpired} />
              )}
            </ModuleHeading>
          ) : selectedModuleSlug === 'transfers' ? (
            // No ModuleHeading here -- PreArrivalTransferForm/
            // PreArrivalConfirmation already render their own back
            // button + title (FormHeading), same as pre-arrival-screen.tsx
            // uses them directly with no extra wrapper.
            transferRequestId ? (
              <PreArrivalConfirmation
                module="transfers"
                id={transferRequestId}
                onDone={() => {
                  setSelectedModuleSlug(null)
                  setTransferRequestId(null)
                }}
              />
            ) : (
              <PreArrivalTransferForm onBack={() => setSelectedModuleSlug(null)} onSubmitted={setTransferRequestId} />
            )
          ) : availableModules === null ? (
            <div className="flex justify-center py-4">
              <div className="h-6 w-6 animate-spin rounded-full border-3 border-line-strong border-t-accent" />
            </div>
          ) : availableModules.length === 0 ? (
            <p className="py-2 text-center text-sm text-muted">{t('directory.empty')}</p>
          ) : selectedModuleSlug === null ? (
            <ModuleDirectory modules={availableModules} onSelect={setSelectedModuleSlug} />
          ) : null}
        </SectionCard>

        {stay && <ContactsCard stay={stay} />}

        <div className="flex items-center justify-between pt-2 pb-4 text-xs text-muted">
          <a href="https://homisuite.com" target="_blank" rel="noreferrer" className="flex items-center gap-1.5 font-semibold hover:underline">
            <img src="/icon-192.png" alt="" className="h-4 w-4 rounded-[3px]" />
            homisuite.com
          </a>
          <span>{t('footer.copyright', { year: CURRENT_YEAR })}</span>
        </div>
      </div>
    </div>
  )
}

// Wraps a module's own content (tabs + its flow/list components), shown
// below a back-to-home control. onBack returns to the directory -- the
// only way out of a module once inside it, now that selecting one is never
// automatic (see the availableModules effect above). The back button is
// sticky, and a `position: sticky` element can only stay pinned within the
// bounds of its own containing block -- so `children` has to render inside
// this same wrapping div (not as further siblings back at the call site)
// for the button to actually stay pinned once a module's own content
// (RequestFlow/DiningFlow/etc.) is long enough to need scrolling. With the
// heading row alone as that containing block (as this used to be split),
// the button would start sticking, then run out of room to stick *within*
// once that short row scrolled past, and scroll away with everything else
// -- leaving no way back to the homepage short of scrolling all the way
// back up.
function ModuleHeading({ slug, onBack, children }: { slug: string; onBack: () => void; children: ReactNode }) {
  const { t } = useLocale()
  const Icon = MODULE_ICONS[slug] ?? Boxes
  const label = MODULE_LABELS[slug]
  const description = MODULE_DESCRIPTIONS[slug]
  return (
    <div className="space-y-2">
      <button
        type="button"
        onClick={onBack}
        className="sticky top-2 z-10 -ml-2 flex cursor-pointer items-center gap-1.5 rounded-full bg-white py-1.5 pr-3 pl-2 text-xs font-semibold text-muted shadow-sm hover:text-foreground"
      >
        <ArrowLeft size={14} /> {t('directory.backToHome')}
      </button>
      <div className="mb-4 flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-accent-soft text-accent">
          <Icon size={20} />
        </span>
        <div>
          <p className="text-base font-semibold text-foreground">{label ? t(label) : slug}</p>
          {description && <p className="text-sm text-muted">{t(description)}</p>}
        </div>
      </div>
      {children}
    </div>
  )
}

// Rendered only once a hotel has more than one guest-facing module enabled
// -- today that never happens (see MODULE_LABELS/MODULE_ICONS above), but
// the moment a second one does, this is what picks between them instead
// of new plumbing.
function ModuleDirectory({ modules, onSelect }: { modules: AvailableModule[]; onSelect: (slug: string) => void }) {
  const { t } = useLocale()
  return (
    <div className="grid grid-cols-2 gap-3">
      {modules.map((module) => {
        const Icon = MODULE_ICONS[module.slug] ?? Boxes
        const label = MODULE_LABELS[module.slug]
        return (
          <button
            key={module.slug}
            type="button"
            onClick={() => onSelect(module.slug)}
            className="flex cursor-pointer flex-col items-center gap-2 rounded-lg border border-line bg-white p-5 text-center shadow-sm transition-colors hover:border-accent-soft-line hover:bg-accent-soft"
          >
            <Icon className="h-7 w-7 text-accent" />
            <span className="text-base font-medium text-foreground">{label ? t(label) : module.display_name}</span>
          </button>
        )
      })}
    </div>
  )
}

function TabButton({ active, onClick, children }: { active: boolean; onClick: () => void; children: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'flex-1 cursor-pointer rounded px-3 py-2 text-base font-medium transition-colors',
        active ? 'bg-white text-foreground shadow-sm' : 'text-muted hover:text-foreground',
      )}
    >
      {children}
    </button>
  )
}
