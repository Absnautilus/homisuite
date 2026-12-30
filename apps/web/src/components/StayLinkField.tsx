import { useEffect, useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { CalendarDays } from 'lucide-react'
import { Button } from '@homisuite/ui'
import { loadLinkedStay, searchStays, type LinkedStay } from '../core/stayLink'

function formatStayDate(iso: string): string {
  return new Intl.DateTimeFormat('it-IT', { day: 'numeric', month: 'short' }).format(new Date(iso))
}

// Search-to-link picker for a soggiorno, shared by any module that keeps a
// record staff may want to connect to a real stay (originally built for
// Smart Inbox's own conversations; reused as-is here rather than rebuilt).
// hotelId is the legacy Hotel Core id the calling module already resolved
// for itself (e.g. via its own resolveXAccess) -- this component does no
// property_id->hotel_id resolution of its own.
export function StayLinkField({ client, hotelId, stayId, disabled, onLink }: {
  client: SupabaseClient
  hotelId: string
  stayId: string | null
  disabled: boolean
  onLink: (stayId: string | null) => Promise<void>
}) {
  const [stay, setStay] = useState<LinkedStay | null>(null)
  const [loadingStay, setLoadingStay] = useState(false)
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<LinkedStay[]>([])
  const [searching, setSearching] = useState(false)
  const [linking, setLinking] = useState(false)

  useEffect(() => {
    if (!stayId) { setStay(null); return }
    setLoadingStay(true)
    loadLinkedStay(client, stayId)
      .then(setStay)
      .catch((cause) => { console.error('StayLinkField: linked stay not loaded', cause); setStay(null) })
      .finally(() => setLoadingStay(false))
  }, [client, stayId])

  useEffect(() => {
    if (stayId || !query.trim()) { setResults([]); return }
    setSearching(true)
    const handle = window.setTimeout(() => {
      searchStays(client, hotelId, query)
        .then(setResults)
        .catch((cause) => { console.error('StayLinkField: stay search failed', cause); setResults([]) })
        .finally(() => setSearching(false))
    }, 300)
    return () => window.clearTimeout(handle)
  }, [client, hotelId, query, stayId])

  async function link(id: string | null) {
    setLinking(true)
    try {
      await onLink(id)
      setQuery('')
      setResults([])
    } finally {
      setLinking(false)
    }
  }

  return (
    <div className="stay-link-field">
      <span className="stay-link-label"><CalendarDays size={12} aria-hidden="true" /> Soggiorno collegato</span>
      {stayId ? (
        loadingStay ? (
          <p className="muted">Caricamento…</p>
        ) : stay ? (
          <div className="stay-link-linked">
            <span>Camera {stay.room_number} · {stay.guest_last_name} · {formatStayDate(stay.check_in_at)}–{formatStayDate(stay.check_out_at)}</span>
            <Button variant="secondary" onClick={() => void link(null)} disabled={disabled || linking}>Scollega</Button>
          </div>
        ) : (
          <p className="muted">Soggiorno non più disponibile.</p>
        )
      ) : (
        <div className="stay-link-search">
          <input
            type="text"
            placeholder="Cerca il soggiorno per cognome…"
            value={query}
            disabled={disabled || linking}
            onChange={(event) => setQuery(event.target.value)}
          />
          {searching ? <p className="muted">Ricerca…</p> : null}
          {!searching && results.length > 0 ? (
            <ul className="stay-link-results">
              {results.map((result) => (
                <li key={result.id}>
                  <button type="button" onClick={() => void link(result.id)} disabled={disabled || linking}>
                    Camera {result.room_number} · {result.guest_last_name} · {formatStayDate(result.check_in_at)}–{formatStayDate(result.check_out_at)}
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      )}
    </div>
  )
}
