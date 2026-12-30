import { useEffect, useState } from 'react'
import { PageHeader } from '@homisuite/ui'
import { supabase } from '../core/client'
import { useModuleRuntime } from '../core/ModuleRuntimeContext'
import { PageState } from '../components/PageState'
import { KnowledgeBaseTab } from '../components/KnowledgeBaseTab'

// Platform-level "Informazioni": the same smart_inbox_knowledge_entries
// content Smart Inbox's own AI pipeline reads, now reachable by any
// authorized staff member regardless of which modules are entitled (see
// its own migration's comment). Gated on platform.knowledge.view/manage --
// a core permission, not module-specific, so this page needs no
// entitlement check the way a module page does.
export function InformationPage() {
  const runtime = useModuleRuntime()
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

  if (!propertyId || access === 'loading') {
    return <PageState kind="loading" title="Caricamento Informazioni…" />
  }
  if (access === 'denied') {
    return <PageState kind="unavailable" title="Non hai accesso a questa sezione." />
  }

  return (
    <div className="page-stack">
      <PageHeader eyebrow={runtime.property?.name} title="Informazioni" description="Le informazioni della struttura, condivise tra tutti i moduli." />
      <KnowledgeBaseTab client={supabase} propertyId={propertyId} canManage={canManage} />
    </div>
  )
}
