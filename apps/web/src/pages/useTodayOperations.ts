import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '../core/client'
import { useModuleRuntime } from '../core/ModuleRuntimeContext'
import { useHousekeepingAccess } from '../modules/housekeeping/useHousekeepingAccess'
import { useDiningAccess } from '../modules/dining/useDiningAccess'
import { useExperiencesAccess } from '../modules/experiences/useExperiencesAccess'
import { useSpecialsAccess } from '../modules/specials/useSpecialsAccess'
import { useTransfersAccess } from '../modules/transfers/useTransfersAccess'
import { loadHomeDashboard, type HomeDashboardData } from './homeDashboard'
import {
  claimGuestRequestForHome, loadHomeServices, loadHomeTodo,
  type HomeAggregationContext, type HomeModuleSlug, type HomeServiceItem, type HomeTodoGroup, type HomeTodoItem,
} from './homeAggregation'
import {
  acceptRequest as acceptTransferRequest, assignTaxiCompany, listActiveTaxiCompaniesForHotel,
  type ActiveTaxiCompany,
} from '../modules/transfers/api'
import { updateReservation as updateDiningReservation } from '../modules/dining/api'
import { confirmExperienceReservation } from '../modules/experiences/api'
import { claimOrder as claimSpecialOrder } from '../modules/specials/api'

// Shared data+action core behind "cosa succede oggi" (Servizi di oggi/Da
// fare oggi/Turno), extracted out of HomePage so Reception's Oggi tab can
// render the exact same cross-module picture instead of re-querying every
// module's own table a second time (see core/stayLink.ts for the same
// extraction reasoning, applied here to Home's aggregation instead of
// Smart Inbox's stay picker). HomePage and ReceptionPage's TodayTab each
// render their own layout around this; only the fetch/action logic lives
// here, once.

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

export function useTodayOperations() {
  const runtime = useModuleRuntime()
  const housekeepingAccess = useHousekeepingAccess()
  const diningAccess = useDiningAccess()
  const experiencesAccess = useExperiencesAccess()
  const specialsAccess = useSpecialsAccess()
  const transfersAccess = useTransfersAccess()
  const enabled = useMemo(
    () => new Set(runtime.entitlements.filter((item) => item.enabled).map((item) => item.slug)),
    [runtime.entitlements],
  )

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

  const urgentCount = todoGroups.filter((group) => group.urgent).reduce((sum, group) => sum + group.items.length, 0)
  const todoCount = todoGroups.reduce((sum, g) => sum + g.items.length, 0)

  return {
    enabled, hotelIds, dashboard, services, todoGroups, homeError,
    pendingKey, errorByGroup, activeTaxiCompanies,
    handleAction, handleAssignTaxi, urgentCount, todoCount,
    housekeepingAccess, diningAccess, experiencesAccess, specialsAccess, transfersAccess,
  }
}
