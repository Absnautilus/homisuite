import { ModuleNav, useRememberedTab } from '@homisuite/ui'
import { CarFront, ListTree, Settings, Inbox } from 'lucide-react'
import { RequestsTab } from './RequestsTab'
import { RoutesTab } from './RoutesTab'
import { TransfersTab } from './TransfersTab'
import { SettingsTab } from './SettingsTab'

interface TransfersPageProps {
  hotelId: string
  hotelName: string
  canManage: boolean
}

const TABS = [
  { value: 'richieste', label: 'Richieste', icon: <Inbox /> },
  { value: 'transfer', label: 'Transfer', icon: <CarFront /> },
  { value: 'tratte', label: 'Tratte', icon: <ListTree /> },
  { value: 'impostazioni', label: 'Impostazioni', icon: <Settings /> },
]

export function TransfersPage({ hotelId, hotelName, canManage }: TransfersPageProps) {
  // Honors any deep link onto a specific sub-tab (e.g. Home's "apri nel
  // modulo" on a confirmed-but-unassigned transfer, which lives under
  // 'transfer' rather than this page's own 'richieste' default) -- not
  // just '?tab=impostazioni' as before.
  const queryTab = new URLSearchParams(window.location.search).get('tab')
  const [tab, setTab] = useRememberedTab('transfers.tab', 'richieste', TABS.some((t) => t.value === queryTab) ? queryTab : null)

  return (
    <div className="page-stack">
      <ModuleNav
        propertyName={hotelName}
        moduleName="Transfer"
        items={TABS}
        value={tab}
        onValueChange={setTab}
        ariaLabel="Sezioni Transfer"
      />
      {/* All four panels stay mounted, same reasoning as every other
          module's own page: unmounting a tab would discard whatever the
          person had open there. */}
      <div hidden={tab !== 'richieste'}><RequestsTab hotelId={hotelId} hotelName={hotelName} canManage={canManage} /></div>
      <div hidden={tab !== 'transfer'}><TransfersTab hotelId={hotelId} canManage={canManage} /></div>
      <div hidden={tab !== 'tratte'}><RoutesTab hotelId={hotelId} canManage={canManage} /></div>
      <div hidden={tab !== 'impostazioni'}><SettingsTab hotelId={hotelId} canManage={canManage} /></div>
    </div>
  )
}
