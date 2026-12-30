import { useEffect, useState } from 'react'
import { ModuleNav, useRememberedTab } from '@homisuite/ui'
import { CalendarClock, ClipboardList, DoorOpen, PackageSearch, Siren, Users } from 'lucide-react'
import { useModuleRuntime } from '../../core/ModuleRuntimeContext'
import { PageState } from '../../components/PageState'
import { TodayTab } from './TodayTab'
import { HandoverTab } from './HandoverTab'

// Property_id-native, same shape as HousekeepingOpsPage/ShiftPlannerPage: no
// ModuleGate/access hook, since Reception reads across already
// property-scoped data (Core rooms/stays, Turni, guest_requests) plus its
// own future tables -- no legacy_hotel_id bridge to resolve first.
const TABS = [
  { value: 'oggi', label: 'Oggi', icon: <ClipboardList /> },
  { value: 'consegne', label: 'Consegne di turno', icon: <CalendarClock /> },
  { value: 'camere', label: 'Camere', icon: <DoorOpen /> },
  { value: 'soggiorni', label: 'Ospiti e soggiorni', icon: <Users /> },
  { value: 'segnalazioni', label: 'Segnalazioni', icon: <Siren /> },
  { value: 'oggetti-smarriti', label: 'Oggetti smarriti', icon: <PackageSearch /> },
]

export function ReceptionPage() {
  const runtime = useModuleRuntime()
  const propertyId = runtime.property?.id ?? null
  const propertyName = runtime.property?.name ?? 'Struttura'
  const entitled = runtime.entitlements.some((item) => item.enabled && item.slug === 'reception')

  const [tab, setTab] = useRememberedTab('reception.tab', 'oggi', null)

  const [canManage, setCanManage] = useState(false)
  useEffect(() => {
    if (!propertyId) return
    let cancelled = false
    void runtime.hasPermission('reception.manage').then((allowed) => { if (!cancelled) setCanManage(allowed) })
    return () => { cancelled = true }
  }, [propertyId, runtime])

  if (!propertyId) {
    return <PageState kind="loading" title="Caricamento Reception…" />
  }
  if (!entitled) {
    return <PageState kind="unavailable" title="Reception non è abilitato per questa struttura." />
  }

  return (
    <div className="page-stack">
      <ModuleNav
        propertyName={propertyName}
        moduleName="Reception"
        items={TABS}
        value={tab}
        onValueChange={setTab}
        ariaLabel="Sezioni Reception"
      />

      {tab === 'oggi' ? (
        <TodayTab propertyId={propertyId} />
      ) : null}
      {tab === 'consegne' ? (
        <HandoverTab propertyId={propertyId} canManage={canManage} />
      ) : null}
      {tab === 'camere' ? (
        <PageState kind="empty" title="Camere" description="La vista operativa delle camere (stato, eccezioni, cambio camera) arriva in un prossimo aggiornamento." />
      ) : null}
      {tab === 'soggiorni' ? (
        <PageState kind="empty" title="Ospiti e soggiorni" description="La vista aggregata per soggiorno (richieste, prenotazioni, note) arriva in un prossimo aggiornamento." />
      ) : null}
      {tab === 'segnalazioni' ? (
        <PageState kind="empty" title="Segnalazioni" description="La gestione di segnalazioni e service recovery arriva in un prossimo aggiornamento." />
      ) : null}
      {tab === 'oggetti-smarriti' ? (
        <PageState kind="empty" title="Oggetti smarriti" description="Il registro condiviso degli oggetti smarriti e ritrovati arriva in un prossimo aggiornamento." />
      ) : null}
    </div>
  )
}
