import { ModuleNav, useRememberedTab } from '@homisuite/ui'
import { CalendarDays, Compass, ListTree, Settings } from 'lucide-react'
import { CategoriesTab } from './CategoriesTab'
import { ExperiencesTab } from './ExperiencesTab'
import { ReservationsTab } from './ReservationsTab'
import { SettingsTab } from './SettingsTab'

interface ExperiencesPageProps {
  hotelId: string
  hotelName: string
  canManage: boolean
}

const TABS = [
  { value: 'prenotazioni', label: 'Prenotazioni', icon: <CalendarDays /> },
  { value: 'esperienze', label: 'Esperienze', icon: <Compass /> },
  { value: 'categorie', label: 'Categorie', icon: <ListTree /> },
  { value: 'impostazioni', label: 'Impostazioni', icon: <Settings /> },
]

export function ExperiencesPage({ hotelId, hotelName, canManage }: ExperiencesPageProps) {
  // Lets the Moduli page's "impostazioni" shortcut (?tab=impostazioni) land
  // directly on this tab, same as Dining's own page.
  const queryTab = new URLSearchParams(window.location.search).get('tab')
  const [tab, setTab] = useRememberedTab('experiences.tab', 'prenotazioni', queryTab === 'impostazioni' ? 'impostazioni' : null)

  return (
    <div className="page-stack">
      <ModuleNav
        propertyName={hotelName}
        moduleName="Esperienze"
        items={TABS}
        value={tab}
        onValueChange={setTab}
        ariaLabel="Sezioni Esperienze"
      />
      {/* All four panels stay mounted, switching only which is visible --
          same reasoning as Dining's own page: unmounting a tab would
          discard whatever the person had open there. */}
      <div hidden={tab !== 'prenotazioni'}><ReservationsTab hotelId={hotelId} canManage={canManage} /></div>
      <div hidden={tab !== 'esperienze'}><ExperiencesTab hotelId={hotelId} canManage={canManage} /></div>
      <div hidden={tab !== 'categorie'}><CategoriesTab hotelId={hotelId} canManage={canManage} /></div>
      <div hidden={tab !== 'impostazioni'}><SettingsTab hotelId={hotelId} canManage={canManage} /></div>
    </div>
  )
}
