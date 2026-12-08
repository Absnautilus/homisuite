import { useEffect, useState } from 'react'
import { useModuleRuntime } from '../../core/ModuleRuntimeContext'
import { supabase } from '../../core/client'
import { resolveTransfersAccess } from './resolveTransfersAccess'
import type { TransfersAccessState as ResolvedState } from './resolveTransfersAccess'

// Same simplified shape as Experiences'/Specials' own useXAccess: no
// staff_profiles lookup step, since Transfer has no legacy per-hotel staff
// concept to bridge either. Reuses the exact same generic RPC
// (legacy_hotel_for_property), which already takes any module_slug.
export type TransfersAccessState = { status: 'loading' } | { status: 'error'; message: string } | ResolvedState

function errorMessage(cause: unknown): string {
  if (cause && typeof cause === 'object') {
    const candidate = cause as { code?: unknown; message?: unknown; details?: unknown; hint?: unknown }
    return [candidate.code, candidate.message, candidate.details, candidate.hint]
      .filter((value): value is string => typeof value === 'string' && value.trim().length > 0)
      .join(' · ')
  }
  return cause instanceof Error ? cause.message : String(cause)
}

export function useTransfersAccess(): TransfersAccessState {
  const runtime = useModuleRuntime()
  const [state, setState] = useState<TransfersAccessState>({ status: 'loading' })

  const entitled = runtime.entitlements.some((item) => item.enabled && item.slug === 'transfers')
  const propertyId = runtime.property?.id ?? null

  useEffect(() => {
    let cancelled = false

    if (!entitled) {
      setState(resolveTransfersAccess({ entitled: false, legacyHotelId: null }))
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
          { p_property_id: propertyId, p_module_slug: 'transfers' } as never,
        ) as { data: string | null; error: Error | null }
        if (cancelled) return
        if (error) throw error
        setState(resolveTransfersAccess({ entitled: true, legacyHotelId: data ?? null }))
      } catch (cause) {
        if (cancelled) return
        console.error('useTransfersAccess', errorMessage(cause))
        setState({ status: 'error', message: errorMessage(cause) })
      }
    })()

    return () => {
      cancelled = true
    }
  }, [propertyId, entitled])

  return state
}
