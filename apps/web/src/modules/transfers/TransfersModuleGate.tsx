import { useEffect, useState } from 'react'
import { useModuleRuntime } from '../../core/ModuleRuntimeContext'
import { PageState } from '../../components/PageState'
import { useTransfersAccess } from './useTransfersAccess'
import { TransfersPage } from './TransfersPage'

// Same shape as SpecialsModuleGate/ExperiencesModuleGate: every non-
// "compatible" state explains itself, since a deep link can reach this
// gate directly even when the nav entry that normally leads here is
// hidden.
export function TransfersModuleGate() {
  const runtime = useModuleRuntime()
  const access = useTransfersAccess()
  const propertyId = runtime.property?.id ?? null
  const [canManage, setCanManage] = useState<boolean | null>(null)

  useEffect(() => {
    if (access.status !== 'compatible' || !propertyId) return
    let cancelled = false
    void runtime
      .hasPermission('transfers.manage')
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
    return <PageState kind="loading" title="Caricamento Transfer…" />
  }

  if (access.status === 'not-entitled') {
    return <PageState kind="unavailable" title="Transfer non è abilitato per questa struttura." />
  }

  if (access.status === 'no-mapping') {
    return <PageState kind="unavailable" title="Transfer non è ancora collegato a questa struttura." />
  }

  if (access.status === 'error') {
    return (
      <PageState
        kind="error"
        title="Impossibile caricare Transfer."
        description="Riprova tra qualche istante. Se il problema continua, contatta l'assistenza."
        action={{ label: 'Ricarica', onClick: () => window.location.reload() }}
      />
    )
  }

  return <TransfersPage hotelId={access.hotelId} hotelName={runtime.property?.name ?? 'Struttura'} canManage={Boolean(canManage)} />
}
