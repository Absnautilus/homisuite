import { useEffect, useState } from 'react'
import { useModuleRuntime } from '../../core/ModuleRuntimeContext'
import { PageState } from '../../components/PageState'
import { useExperiencesAccess } from './useExperiencesAccess'
import { ExperiencesPage } from './ExperiencesPage'

// Same shape as DiningModuleGate: every non-"compatible" state explains
// itself, since a deep link can reach this gate directly even when the nav
// entry that normally leads here is hidden (which, for this module, is
// always -- its `modules` row is 'in_development', so getEnabledModules
// never returns it as entitled for a real property yet; this route only
// matters once/if that status is flipped to testing/beta/active).
export function ExperiencesModuleGate() {
  const runtime = useModuleRuntime()
  const access = useExperiencesAccess()
  const propertyId = runtime.property?.id ?? null
  const [canManage, setCanManage] = useState<boolean | null>(null)

  // experiences.manage is the same Core permission experience_categories_admin_write
  // /experiences_admin_write evaluate -- "can this person manage the
  // catalog" always matches what the server will actually allow.
  useEffect(() => {
    if (access.status !== 'compatible' || !propertyId) return
    let cancelled = false
    void runtime
      .hasPermission('experiences.manage')
      .then((allowed) => {
        if (!cancelled) setCanManage(allowed)
      })
      .catch(() => {
        if (!cancelled) setCanManage(false)
      })
    return () => {
      cancelled = true
    }
  }, [access, propertyId, runtime])

  if (access.status === 'loading' || (access.status === 'compatible' && canManage === null)) {
    return <PageState kind="loading" title="Caricamento Esperienze…" />
  }

  if (access.status === 'not-entitled') {
    return <PageState kind="unavailable" title="Esperienze non è abilitato per questa struttura." />
  }

  if (access.status === 'no-mapping') {
    return <PageState kind="unavailable" title="Esperienze non è ancora collegato a questa struttura." />
  }

  if (access.status === 'error') {
    return (
      <PageState
        kind="error"
        title="Impossibile caricare Esperienze."
        description="Riprova tra qualche istante. Se il problema continua, contatta l'assistenza."
        action={{ label: 'Ricarica', onClick: () => window.location.reload() }}
      />
    )
  }

  return (
    <ExperiencesPage
      hotelId={access.hotelId}
      hotelName={runtime.property?.name ?? 'Struttura'}
      canManage={Boolean(canManage)}
    />
  )
}
