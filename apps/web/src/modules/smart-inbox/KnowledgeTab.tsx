import { useEffect, useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { KnowledgeBaseTab } from '../../components/KnowledgeBaseTab'
import { loadGaps } from './api'

// Thin wrapper: the actual list/edit UI and its data layer were promoted to
// a shared, Platform-level component (see KnowledgeBaseTab's own comment)
// since any module -- not just Smart Inbox -- can now read/edit this same
// "Informazioni" content. This wrapper only adds what's genuinely Smart
// Inbox-specific: the AI-derived "guests asked, but it's not written here"
// gap list.
export function KnowledgeTab({ client, propertyId, canManage }: { client: SupabaseClient; propertyId: string; canManage: boolean }) {
  const [gaps, setGaps] = useState<Array<{ topic: string; count: number }>>([])

  useEffect(() => {
    let cancelled = false
    loadGaps(client, propertyId)
      .then((found) => { if (!cancelled) setGaps(found.missingInfo) })
      .catch(() => { if (!cancelled) setGaps([]) })
    return () => { cancelled = true }
  }, [client, propertyId])

  return <KnowledgeBaseTab client={client} propertyId={propertyId} canManage={canManage} gaps={gaps} />
}
