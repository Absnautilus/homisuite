import { useEffect, useState } from 'react'
import { ModuleNav, useRememberedTab } from '@homisuite/ui'
import { CarFront, Compass, UtensilsCrossed } from 'lucide-react'
import { useModuleRuntime } from '../core/ModuleRuntimeContext'
import { PageState } from '../components/PageState'
import { useTransfersAccess } from '../modules/transfers/useTransfersAccess'
import { PartnerTab } from '../modules/transfers/PartnerTab'

// Single, module-agnostic place every partner/commission account is
// managed from (see navigation.ts's own comment) -- one tab per module
// that has its own partner concept, instead of "Account partner" and
// commercial-terms forms duplicated inside each module's own settings.
// Transfer first (PartnerTab, moved verbatim from the old
// transfers/SettingsTab.tsx); Dining/Esperienze follow in the same shape
// in a later pass -- each currently has its own partner UI spread across
// two places (a settings-tab section and each item's own management
// slide-over), which needs its own careful consolidation, not a quick port.
const TABS = [
  { value: 'transfer', label: 'Transfer', icon: <CarFront /> },
  { value: 'dining', label: 'Ristorazione', icon: <UtensilsCrossed /> },
  { value: 'experiences', label: 'Esperienze', icon: <Compass /> },
]

export function PartnerPage() {
  const runtime = useModuleRuntime()
  const [tab, setTab] = useRememberedTab('partner.tab', 'transfer', null)
  const propertyName = runtime.property?.name ?? 'Struttura'

  return (
    <div className="page-stack">
      <ModuleNav
        propertyName={propertyName}
        moduleName="Partner"
        items={TABS}
        value={tab}
        onValueChange={setTab}
        ariaLabel="Sezioni Partner"
      />
      <div hidden={tab !== 'transfer'}><TransferPartnerSection /></div>
      <div hidden={tab !== 'dining'}>
        <PageState kind="unavailable" title="Ristorazione" description="La gestione dei partner di Ristorazione arriva in un prossimo aggiornamento -- per ora resta nelle Impostazioni del modulo." />
      </div>
      <div hidden={tab !== 'experiences'}>
        <PageState kind="unavailable" title="Esperienze" description="La gestione dei partner di Esperienze arriva in un prossimo aggiornamento -- per ora resta nelle Impostazioni del modulo." />
      </div>
    </div>
  )
}

// Same gating shape as TransfersModuleGate: every non-"compatible" state
// explains itself, since switching to this tab is a deep link in all but
// name (remembered via useRememberedTab, so a reload can land here
// directly).
function TransferPartnerSection() {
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
    return <PageState kind="loading" title="Caricamento partner Transfer…" />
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
        title="Impossibile caricare i partner Transfer."
        description="Riprova tra qualche istante. Se il problema continua, contatta l'assistenza."
        action={{ label: 'Ricarica', onClick: () => window.location.reload() }}
      />
    )
  }

  return <PartnerTab hotelId={access.hotelId} canManage={Boolean(canManage)} />
}
