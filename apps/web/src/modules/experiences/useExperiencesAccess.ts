import { useEffect, useState } from 'react'
import { useModuleRuntime } from '../../core/ModuleRuntimeContext'
import { supabase } from '../../core/client'
import { resolveExperiencesAccess } from './resolveExperiencesAccess'
import type { ExperiencesAccessState as ResolvedState } from './resolveExperiencesAccess'

// Simpler than Dining's own useDiningAccess: no staff_profiles lookup step,
// since Experiences has no legacy per-hotel staff concept to bridge (see
// resolveExperiencesAccess's own comment). The only thing this still needs
// to resolve is the legacy hotel_id itself -- experience_categories/
// experiences/experience_reservation_requests are hotel_id-keyed, not
// property_id-keyed, same as every other legacy-era module's tables.
//
// Reuses the exact same generic RPC Dining's core-sdk wrapper
// (getDiningLegacyHotelId) calls, legacy_hotel_for_property(p_property_id,
// p_module_slug) -- it already takes any module_slug and checks
// has_module_access(p_property_id, p_module_slug) itself, so no core-sdk
// change was needed to reuse it for 'experiences'. Called directly here
// (bypassing core-sdk's own typed wrapper, which only exists for 'dining')
// rather than adding a near-identical getExperiencesLegacyHotelId to that
// shared package for a single call site.
export type ExperiencesAccessState = { status: 'loading' } | { status: 'error'; message: string } | ResolvedState

function errorMessage(cause: unknown): string {
  if (cause && typeof cause === 'object') {
    const candidate = cause as { code?: unknown; message?: unknown; details?: unknown; hint?: unknown }
    return [candidate.code, candidate.message, candidate.details, candidate.hint]
      .filter((value): value is string => typeof value === 'string' && value.trim().length > 0)
      .join(' · ')
  }
  return cause instanceof Error ? cause.message : String(cause)
}

export function useExperiencesAccess(): ExperiencesAccessState {
  const runtime = useModuleRuntime()
  const [state, setState] = useState<ExperiencesAccessState>({ status: 'loading' })

  const entitled = runtime.entitlements.some((item) => item.enabled && item.slug === 'experiences')
  const propertyId = runtime.property?.id ?? null

  useEffect(() => {
    let cancelled = false

    if (!entitled) {
      setState(resolveExperiencesAccess({ entitled: false, legacyHotelId: null }))
      return () => {
        cancelled = true
      }
    }
    if (!propertyId) {
      setState({ status: 'loading' })
      return () => {
        cancelled = true
      }
    }

    setState({ status: 'loading' })

    void (async () => {
      try {
        const { data, error } = await supabase.rpc(
          'legacy_hotel_for_property' as never,
          { p_property_id: propertyId, p_module_slug: 'experiences' } as never,
        ) as { data: string | null; error: Error | null }
        if (cancelled) return
        if (error) throw error
        setState(resolveExperiencesAccess({ entitled: true, legacyHotelId: data ?? null }))
      } catch (cause) {
        if (cancelled) return
        console.error('useExperiencesAccess', errorMessage(cause))
        setState({ status: 'error', message: errorMessage(cause) })
      }
    })()

    return () => {
      cancelled = true
    }
  }, [propertyId, entitled])

  return state
}
