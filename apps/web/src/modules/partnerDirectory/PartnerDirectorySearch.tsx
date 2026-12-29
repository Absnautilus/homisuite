import { useCallback, useEffect, useState } from 'react'
import { Search } from 'lucide-react'
import { Button } from '@homisuite/ui'
import { supabase } from '../../core/client'
import { useModuleRuntime } from '../../core/ModuleRuntimeContext'
import { createHotelPartnerRequest, searchPartnerDirectory } from './api'
import type { PartnerDirectoryResult, SelfRegisterableKind } from './types'

// The "Scopri" subnav view's own list -- loaded in full as soon as the tab
// opens (search_partner_directory with no query already lists everyone,
// same RPC, so there's no separate "browse all" endpoint to add), with the
// text field acting as a live filter over it rather than a search a person
// has to explicitly trigger. Debounced (300ms) since it's now a query on
// every keystroke instead of one submit.
export function PartnerDirectorySearch({ hotelId, kind, onInvited }: { hotelId: string; kind: SelfRegisterableKind; onInvited: () => void }) {
  const runtime = useModuleRuntime()
  const directoryEnabled = runtime.entitlements.some((item) => item.enabled && item.slug === 'partner_directory')

  const [query, setQuery] = useState('')
  const [results, setResults] = useState<PartnerDirectoryResult[] | null>(null)
  const [loading, setLoading] = useState(false)
  const [invitingId, setInvitingId] = useState<string | null>(null)
  const [invitedIds, setInvitedIds] = useState<Set<string>>(new Set())
  const [error, setError] = useState<string | null>(null)

  const runSearch = useCallback(async (q: string) => {
    setLoading(true)
    setError(null)
    try {
      setResults(await searchPartnerDirectory(supabase, hotelId, kind, q))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setLoading(false)
    }
  }, [hotelId, kind])

  useEffect(() => {
    if (!directoryEnabled) return
    const timer = setTimeout(() => { void runSearch(query) }, 300)
    return () => clearTimeout(timer)
  }, [query, directoryEnabled, runSearch])

  async function invite(result: PartnerDirectoryResult) {
    setInvitingId(result.id)
    setError(null)
    try {
      await createHotelPartnerRequest(supabase, hotelId, result.id, null)
      setInvitedIds((prev) => new Set(prev).add(result.id))
      onInvited()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setInvitingId(null)
    }
  }

  if (!directoryEnabled) {
    return (
      <p className="muted" style={{ margin: 0 }}>
        La Vetrina Partner è una funzione a pagamento non ancora attiva per questa struttura. Puoi comunque ricevere e rispondere a richieste da partner che ti cercano loro.
      </p>
    )
  }

  return (
    <div style={{ display: 'grid', gap: 10 }}>
      {error ? <p className="form-error" role="alert">{error}</p> : null}
      <label className="form-field" style={{ margin: 0 }}><span>Filtra per nome</span>
        <div style={{ position: 'relative' }}>
          <Search size={15} style={{ position: 'absolute', left: 11, top: '50%', transform: 'translateY(-50%)', color: 'var(--muted)' }} />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Tutti i partner disponibili" style={{ paddingLeft: 34 }} />
        </div>
      </label>
      {results === null || loading ? (
        <p className="muted" style={{ margin: 0 }}>Caricamento…</p>
      ) : results.length === 0 ? (
        <p className="muted" style={{ margin: 0 }}>Nessun risultato.</p>
      ) : (
        <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: 6 }}>
          {results.map((result) => (
            <li key={result.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <span>{result.name}</span>
              <Button variant="secondary" size="sm" disabled={invitingId === result.id || invitedIds.has(result.id)} onClick={() => void invite(result)}>
                {invitedIds.has(result.id) ? 'Invitata' : invitingId === result.id ? 'Invio…' : 'Invita'}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
