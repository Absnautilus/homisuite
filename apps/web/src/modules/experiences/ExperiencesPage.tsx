import { ModuleNav, useRememberedTab } from '@homisuite/ui'
import { CalendarDays, Compass, ListTree } from 'lucide-react'
import { CategoriesTab } from './CategoriesTab'
import { ExperiencesTab } from './ExperiencesTab'
import { ReservationsTab } from './ReservationsTab'

interface ExperiencesPageProps {
  hotelId: string
  hotelName: string
  canManage: boolean
}

const TABS = [
  { value: 'prenotazioni', label: 'Prenotazioni', icon: <CalendarDays /> },
  { value: 'esperienze', label: 'Esperienze', icon: <Compass /> },
  { value: 'categorie', label: 'Categorie', icon: <ListTree /> },
]

// The Impostazioni tab was removed -- its entire content (partner
// operators/accounts) moved to the shell's own Partner page.
export function ExperiencesPage({ hotelId, hotelName, canManage }: ExperiencesPageProps) {
  const [tab, setTab] = useRememberedTab('experiences.tab', 'prenotazioni')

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
      {/* All panels stay mounted, switching only which is visible --
          same reasoning as Dining's own page: unmounting a tab would
          discard whatever the person had open there. */}
      <div hidden={tab !== 'prenotazioni'}><ReservationsTab hotelId={hotelId} canManage={canManage} /></div>
      <div hidden={tab !== 'esperienze'}><ExperiencesTab hotelId={hotelId} canManage={canManage} /></div>
      <div hidden={tab !== 'categorie'}><CategoriesTab hotelId={hotelId} canManage={canManage} /></div>
    </div>
  )
}
