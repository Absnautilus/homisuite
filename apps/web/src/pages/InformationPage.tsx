import { useEffect, useState } from 'react'
import { ModuleNav } from '@homisuite/ui'
import { supabase } from '../core/client'
import { useModuleRuntime } from '../core/ModuleRuntimeContext'
import { PageState } from '../components/PageState'
import { KnowledgeBaseTab } from '../components/KnowledgeBaseTab'
import { useStructureNav } from './HotelCorePages'

// "Informazioni", a tab of Struttura e Team: the same smart_inbox_knowledge_entries
// content Smart Inbox's own AI pipeline reads, now reachable by any
// authorized staff member regardless of which modules are entitled (see
// its own migration's comment). Gated on platform.knowledge.view/manage --
// a core permission, not module-specific, so this page needs no
// entitlement check the way a module page does.
export function InformationPage() {
  const runtime = useModuleRuntime()
  const nav = useStructureNav()
  const propertyId = runtime.property?.id ?? null
  const [access, setAccess] = useState<'loading' | 'allowed' | 'denied'>('loading')
  const [canManage, setCanManage] = useState(false)

  useEffect(() => {
    if (!propertyId) return
    let cancelled = false
    // Both checks in parallel, not chained -- this tab was the one that
    // visibly flashed the generic loading skeleton on first visit (while
    // every other Struttura e Team tab resolves its own single permission
    // check fast enough not to), because it paid two sequential
    // hasPermission round trips before rendering anything.
    void Promise.all([
      runtime.hasPermission('platform.knowledge.view'),
      runtime.hasPermission('platform.knowledge.manage'),
    ]).then(([viewAllowed, manageAllowed]) => {
      if (cancelled) return
      setCanManage(manageAllowed)
      setAccess(viewAllowed ? 'allowed' : 'denied')
    })
    return () => { cancelled = true }
  }, [propertyId, runtime])

  return (
    <div className="page-stack">
      <ModuleNav propertyName={runtime.property?.name ?? 'Struttura'} moduleName="Struttura e Team" items={nav.items} value={nav.value} onValueChange={nav.onValueChange} ariaLabel="Struttura e Team" />
      {access === 'denied' ? (
        <PageState kind="unavailable" title="Non hai accesso a questa sezione." />
      ) : (
        <>
          {!propertyId || access === 'loading' ? <PageState kind="loading" title="Caricamento Informazioni…" /> : null}
          {/* Mounted as soon as propertyId is known, not gated on access
              resolving first -- its own entries fetch then runs in
              parallel with the permission check above instead of only
              starting once that's already done, cutting what would
              otherwise be two sequential network round trips down to
              one. Access is still enforced server-side by RLS and by
              only ever making this visible once 'allowed'. */}
          {propertyId ? (
            <div hidden={access !== 'allowed'}>
              <KnowledgeBaseTab client={supabase} propertyId={propertyId} canManage={canManage} />
            </div>
          ) : null}
        </>
      )}
    </div>
  )
}
