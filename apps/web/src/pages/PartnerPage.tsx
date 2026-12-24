import { useEffect, useState } from 'react'
import { ModuleNav, useRememberedTab } from '@homisuite/ui'
import { CarFront, Compass, UtensilsCrossed } from 'lucide-react'
import { useModuleRuntime } from '../core/ModuleRuntimeContext'
import { PageState } from '../components/PageState'
import { useTransfersAccess } from '../modules/transfers/useTransfersAccess'
import { PartnerTab } from '../modules/transfers/PartnerTab'
import { useDiningAccess } from '../modules/dining/useDiningAccess'
import { PartnerAccountsSection as DiningPartnerAccountsSection } from '../modules/dining/PartnerAccountsSection'
import { useExperiencesAccess } from '../modules/experiences/useExperiencesAccess'
import { PartnerAccountsSection as ExperiencesPartnerAccountsSection } from '../modules/experiences/PartnerAccountsSection'

// Single, module-agnostic place every partner/commission account is
// managed from (see navigation.ts's own comment) -- one tab per module
// that has its own partner concept, instead of "Account partner" and
// commercial-terms forms duplicated inside each module's own settings.
// Transfer's tab (PartnerTab) moves its full commercial-terms UI here,
// since taxi companies/terms are genuinely per-partner-per-hotel.
// Dining/Esperienze are narrower on purpose: commission/contact fields
// and the partner link are per-restaurant/per-experience data (saved
// alongside each item's own public fields), not per-partner, so only
// the partner list + both account-creation modes (credentials/email
// invite) moved here -- those two fields stay in each item's own
// management slide-over.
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
      <div hidden={tab !== 'dining'}><DiningPartnerSection /></div>
      <div hidden={tab !== 'experiences'}><ExperiencesPartnerSection /></div>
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

// Same gating shape as DiningModuleGate, including its extra 'no-profile'
// state (Dining's staff_profiles-scoped legacy mapping, unlike Transfer).
function DiningPartnerSection() {
  const runtime = useModuleRuntime()
  const access = useDiningAccess()
  const propertyId = runtime.property?.id ?? null
  const [canManage, setCanManage] = useState<boolean | null>(null)

  useEffect(() => {
    if (access.status !== 'compatible' || !propertyId) return
    let cancelled = false
    void runtime
      .hasPermission('dining.manage')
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
    return <PageState kind="loading" title="Caricamento partner Ristorazione…" />
  }

  if (access.status === 'not-entitled') {
    return <PageState kind="unavailable" title="Ristorazione non è abilitata per questa struttura." />
  }

  if (access.status === 'no-mapping') {
    return <PageState kind="unavailable" title="Ristorazione non è ancora collegata a questa struttura." />
  }

  if (access.status === 'no-profile') {
    return (
      <PageState
        kind="unavailable"
        title="Non hai un profilo operativo per questa struttura."
        description="Gli accessi operativi si gestiscono da Team."
      />
    )
  }

  if (access.status === 'error') {
    return (
      <PageState
        kind="error"
        title="Impossibile caricare i partner Ristorazione."
        description="Riprova tra qualche istante. Se il problema continua, contatta l'assistenza."
        action={{ label: 'Ricarica', onClick: () => window.location.reload() }}
      />
    )
  }

  return <DiningPartnerAccountsSection hotelId={access.hotelId} canManage={Boolean(canManage)} />
}

// Same gating shape as ExperiencesModuleGate.
function ExperiencesPartnerSection() {
  const runtime = useModuleRuntime()
  const access = useExperiencesAccess()
  const propertyId = runtime.property?.id ?? null
  const [canManage, setCanManage] = useState<boolean | null>(null)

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
    return <PageState kind="loading" title="Caricamento partner Esperienze…" />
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
        title="Impossibile caricare i partner Esperienze."
        description="Riprova tra qualche istante. Se il problema continua, contatta l'assistenza."
        action={{ label: 'Ricarica', onClick: () => window.location.reload() }}
      />
    )
  }

  return <ExperiencesPartnerAccountsSection hotelId={access.hotelId} canManage={Boolean(canManage)} />
}
