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
    void runtime.hasPermission('platform.knowledge.view').then((allowed) => {
      if (cancelled) return
      if (!allowed) { setAccess('denied'); return }
      void runtime.hasPermission('platform.knowledge.manage').then((manage) => {
        if (cancelled) return
        setCanManage(manage)
        setAccess('allowed')
      })
    })
    return () => { cancelled = true }
  }, [propertyId, runtime])

  return (
    <div className="page-stack">
      <ModuleNav propertyName={runtime.property?.name ?? 'Struttura'} moduleName="Struttura e Team" items={nav.items} value={nav.value} onValueChange={nav.onValueChange} ariaLabel="Struttura e Team" />
      {!propertyId || access === 'loading' ? (
        <PageState kind="loading" title="Caricamento Informazioni…" />
      ) : access === 'denied' ? (
        <PageState kind="unavailable" title="Non hai accesso a questa sezione." />
      ) : (
        <KnowledgeBaseTab client={supabase} propertyId={propertyId} canManage={canManage} />
      )}
    </div>
  )
}
