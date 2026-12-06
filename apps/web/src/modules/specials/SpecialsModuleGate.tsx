import { useEffect, useState } from 'react'
import { useModuleRuntime } from '../../core/ModuleRuntimeContext'
import { PageState } from '../../components/PageState'
import { useSpecialsAccess } from './useSpecialsAccess'
import { SpecialsPage } from './SpecialsPage'

// Same shape as ExperiencesModuleGate: every non-"compatible" state
// explains itself, since a deep link can reach this gate directly even
// when the nav entry that normally leads here is hidden (which, for this
// module, is always -- its `modules` row is 'in_development').
export function SpecialsModuleGate() {
  const runtime = useModuleRuntime()
  const access = useSpecialsAccess()
  const propertyId = runtime.property?.id ?? null
  const [canManage, setCanManage] = useState<boolean | null>(null)
  const [profileId, setProfileId] = useState<string | null>(null)

  // specials.manage is the same Core permission special_categories_admin_write
  // /specials_admin_write evaluate.
  useEffect(() => {
    if (access.status !== 'compatible' || !propertyId) return
    let cancelled = false
    void runtime
      .hasPermission('specials.manage')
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

  useEffect(() => {
    setProfileId(runtime.profile?.id ?? null)
  }, [runtime.profile])

  if (access.status === 'loading' || (access.status === 'compatible' && canManage === null)) {
    return <PageState kind="loading" title="Caricamento Specials…" />
  }

  if (access.status === 'not-entitled') {
    return <PageState kind="unavailable" title="Specials non è abilitato per questa struttura." />
  }

  if (access.status === 'no-mapping') {
    return <PageState kind="unavailable" title="Specials non è ancora collegato a questa struttura." />
  }

  if (access.status === 'error') {
    return (
      <PageState
        kind="error"
        title="Impossibile caricare Specials."
        description="Riprova tra qualche istante. Se il problema continua, contatta l'assistenza."
        action={{ label: 'Ricarica', onClick: () => window.location.reload() }}
      />
    )
  }

  return (
    <SpecialsPage
      hotelId={access.hotelId}
      hotelName={runtime.property?.name ?? 'Struttura'}
      canManage={Boolean(canManage)}
      profileId={profileId}
    />
  )
}
