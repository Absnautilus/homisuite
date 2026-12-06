import { ModuleNav, useRememberedTab } from '@homisuite/ui'
import { Gift, ListTree, Package } from 'lucide-react'
import { CategoriesTab } from './CategoriesTab'
import { SpecialsTab } from './SpecialsTab'
import { OrdersTab } from './OrdersTab'

interface SpecialsPageProps {
  hotelId: string
  hotelName: string
  canManage: boolean
  profileId: string | null
}

// Three tabs, not Experiences' four: no Impostazioni tab, since there's
// no partner-account management to put there yet (specials.partner_id is
// a plain unused column for now -- see the backend migration's own
// header).
const TABS = [
  { value: 'ordini', label: 'Ordini', icon: <Gift /> },
  { value: 'prodotti', label: 'Prodotti', icon: <Package /> },
  { value: 'categorie', label: 'Categorie', icon: <ListTree /> },
]

export function SpecialsPage({ hotelId, hotelName, canManage, profileId }: SpecialsPageProps) {
  const [tab, setTab] = useRememberedTab('specials.tab', 'ordini', null)

  return (
    <div className="page-stack">
      <ModuleNav
        propertyName={hotelName}
        moduleName="Specials"
        items={TABS}
        value={tab}
        onValueChange={setTab}
        ariaLabel="Sezioni Specials"
      />
      {/* All three panels stay mounted, same reasoning as Experiences'/
          Dining's own pages: unmounting a tab would discard whatever the
          person had open there. */}
      <div hidden={tab !== 'ordini'}><OrdersTab hotelId={hotelId} canManage={canManage} profileId={profileId} /></div>
      <div hidden={tab !== 'prodotti'}><SpecialsTab hotelId={hotelId} canManage={canManage} /></div>
      <div hidden={tab !== 'categorie'}><CategoriesTab hotelId={hotelId} canManage={canManage} /></div>
    </div>
  )
}
