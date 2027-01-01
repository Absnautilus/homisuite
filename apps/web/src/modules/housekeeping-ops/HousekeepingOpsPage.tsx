import { useEffect, useState } from 'react'
import { ModuleNav, useRememberedTab } from '@homisuite/ui'
import { CalendarDays, ClipboardList, MessageSquare, Package, Sparkles, Wrench } from 'lucide-react'
import { useModuleRuntime } from '../../core/ModuleRuntimeContext'
import { PageState } from '../../components/PageState'
import { PuliziaCameraOggiTab } from './PuliziaCameraOggiTab'
import { PuliziaCameraChecklistTab } from './PuliziaCameraChecklistTab'
import { ManutenzioneTab } from './ManutenzioneTab'
import { OrdiniFornitoriTab } from './OrdiniFornitoriTab'
import { MessaggiTab } from './MessaggiTab'
import { CalendarioTab } from './CalendarioTab'
import { MessagingPage } from '../messaging/MessagingPage'
import { useIsMobile } from '../../lib/useIsMobile'

// Property_id-native, same shape as ShiftPlannerPage: no ModuleGate/access
// hook, since there's no legacy_hotel_id bridge on the manager side (see
// the migration's own header). canManage/canView are resolved inline, the
// same two checks ShiftPlannerPage makes for shifts.view/shifts.manage.
const PRIMARY_TABS = [
  { value: 'pulizia', label: 'Pulizia camera', icon: <Sparkles /> },
  { value: 'manutenzione', label: 'Manutenzione', icon: <Wrench /> },
  { value: 'fornitori', label: 'Ordini e fornitori', icon: <Package /> },
  { value: 'messaggi', label: 'Messaggi', icon: <MessageSquare /> },
  { value: 'calendario', label: 'Calendario', icon: <CalendarDays /> },
]

const PULIZIA_SUBTABS = [
  { value: 'oggi', label: 'Oggi' },
  { value: 'checklist', label: 'Checklist' },
  { value: 'mansionario', label: 'Mansionario', icon: <ClipboardList /> },
]

const FORNITORI_SUBTABS = [
  { value: 'scorte', label: 'Scorte' },
  { value: 'ordini', label: 'Ordini' },
  { value: 'magazzino', label: 'Magazzino' },
  { value: 'anagrafica', label: 'Fornitori' },
  { value: 'categorie', label: 'Categorie' },
]

type AccessState = 'loading' | 'ready' | 'not-entitled'

export function HousekeepingOpsPage() {
  const runtime = useModuleRuntime()
  const propertyId = runtime.property?.id ?? null
  const propertyName = runtime.property?.name ?? 'Struttura'
  const entitled = runtime.entitlements.some((item) => item.enabled && item.slug === 'housekeeping')
  const [access, setAccess] = useState<AccessState>('loading')
  const [canManage, setCanManage] = useState(false)
  const isMobile = useIsMobile()

  // ?tab=/?sub= deep link (NotificationsBell's low-stock alerts land on
  // fornitori/scorte this way), same pattern as TransfersPage's own ?tab=.
  const queryParams = new URLSearchParams(window.location.search)
  const queryTab = queryParams.get('tab')
  const querySub = queryParams.get('sub')

  const [tab, setTab] = useRememberedTab('housekeeping-ops.tab', 'pulizia', PRIMARY_TABS.some((t) => t.value === queryTab) ? queryTab : null)
  const [puliziaSubtab, setPuliziaSubtab] = useRememberedTab('housekeeping-ops.pulizia.subtab', 'oggi', queryTab === 'pulizia' && PULIZIA_SUBTABS.some((t) => t.value === querySub) ? querySub : null)
  const [fornitoriSubtab, setFornitoriSubtab] = useRememberedTab('housekeeping-ops.fornitori.subtab', 'scorte', queryTab === 'fornitori' && FORNITORI_SUBTABS.some((t) => t.value === querySub) ? querySub : null)

  useEffect(() => {
    if (!propertyId) return
    if (!entitled) {
      setAccess('not-entitled')
      return
    }
    let cancelled = false
    setAccess('loading')
    void runtime.hasPermission('housekeeping.manage').then((allowed) => {
      if (cancelled) return
      setCanManage(allowed)
      setAccess('ready')
    })
    return () => {
      cancelled = true
    }
  }, [propertyId, entitled, runtime])

  if (access === 'loading' || !propertyId) {
    return <PageState kind="loading" title="Caricamento Housekeeping…" />
  }
  if (access === 'not-entitled') {
    return <PageState kind="unavailable" title="Housekeeping non è abilitato per questa struttura." />
  }

  return (
    <div className="page-stack">
      <ModuleNav
        propertyName={propertyName}
        moduleName="Housekeeping"
        items={PRIMARY_TABS}
        value={tab}
        onValueChange={setTab}
        ariaLabel="Sezioni Housekeeping"
        secondary={tab === 'pulizia' ? {
          items: PULIZIA_SUBTABS,
          value: puliziaSubtab,
          onValueChange: setPuliziaSubtab,
          ariaLabel: 'Viste Pulizia camera',
        } : tab === 'fornitori' ? {
          items: FORNITORI_SUBTABS,
          value: fornitoriSubtab,
          onValueChange: setFornitoriSubtab,
          ariaLabel: 'Viste Ordini e fornitori',
        } : undefined}
      />

      {tab === 'pulizia' ? (
        <>
          <div hidden={puliziaSubtab !== 'oggi'}>
            <PuliziaCameraOggiTab propertyId={propertyId} canManage={canManage} />
          </div>
          <div hidden={puliziaSubtab !== 'checklist'}>
            <PuliziaCameraChecklistTab propertyId={propertyId} canManage={canManage} />
          </div>
          <div hidden={puliziaSubtab !== 'mansionario'}>
            <PageState kind="unavailable" title="Mansionario" description="Il manuale consultabile e il check struttura per i facchini arrivano in un prossimo aggiornamento." />
          </div>
        </>
      ) : null}
      {tab === 'manutenzione' ? (
        <ManutenzioneTab propertyId={propertyId} canManage={canManage} />
      ) : null}
      {tab === 'fornitori' ? (
        <OrdiniFornitoriTab propertyId={propertyId} propertyName={propertyName} canManage={canManage} subtab={fornitoriSubtab} />
      ) : null}
      {tab === 'messaggi' ? (
        isMobile ? <MessaggiTab propertyId={propertyId} /> : <MessagingPage />
      ) : null}
      {tab === 'calendario' ? (
        <CalendarioTab propertyId={propertyId} canManage={canManage} />
      ) : null}
    </div>
  )
}
