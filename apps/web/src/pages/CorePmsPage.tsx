import { Plug } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { ModuleNav } from '@homisuite/ui'
import { PageState } from '../components/PageState'
import { useModuleRuntime } from '../core/ModuleRuntimeContext'
import { useStructureNav } from './HotelCorePages'

// Step 2 of docs/architecture/hotel-core-pms-ownership.md: the PMS form
// itself now lives only in the Platform "Integrazioni" page
// (IntegrationsPage.tsx), reading/writing through the Core-native
// core_get_pms_integration_status/core_save_pms_integration RPCs instead
// of this tab's old Housekeeping-coupled ones. This tab stays in Struttura
// e Team (bookmarks/muscle memory) but now just links to the new page,
// per the plan's "replace Housekeeping's PMS tab with a link to Core
// Integrations". The legacy get_pms_integration_status/
// save_pms_integration RPCs and modules/housekeeping's own
// PmsIntegrationPage component are untouched during this compatibility
// window.
export function CorePmsPage() {
  const runtime = useModuleRuntime()
  const nav = useStructureNav()
  const navigate = useNavigate()
  const canView = Boolean(runtime.property)

  return (
    <div className="page-stack">
      <ModuleNav propertyName={runtime.property?.name ?? 'Struttura'} moduleName="Struttura e Team" items={nav.items} value={nav.value} onValueChange={nav.onValueChange} ariaLabel="Struttura e Team" />
      {canView ? (
        <PageState
          kind="unavailable"
          icon={Plug}
          title="Integrazione PMS si è trasferita in Piattaforma."
          description="Configura il gestionale (PMS) della struttura dalla nuova sezione Integrazioni."
          action={{ label: 'Vai a Integrazioni', onClick: () => navigate('/integrazioni') }}
        />
      ) : null}
    </div>
  )
}
