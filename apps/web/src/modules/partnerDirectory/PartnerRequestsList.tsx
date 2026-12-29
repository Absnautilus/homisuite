import { useCallback, useEffect, useState } from 'react'
import { Check, X } from 'lucide-react'
import { Button } from '@homisuite/ui'
import { supabase } from '../../core/client'
import { listHotelPartnerRequests, respondToHotelPartnerRequest } from './api'
import type { HotelPartnerRequest, SelfRegisterableKind } from './types'

// The "Richieste" subnav view -- separated from the operator list on its
// own request (see HotelPartnerConnections's own header comment, now
// retired in favor of this and the other smaller pieces it split into):
// a pending request is a thing to act on, not something that belongs
// buried inside a list of settled operators.
export function PartnerRequestsList({ hotelId, kind }: { hotelId: string; kind: SelfRegisterableKind }) {
  const [requests, setRequests] = useState<HotelPartnerRequest[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [respondingId, setRespondingId] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      setError(null)
      setRequests(await listHotelPartnerRequests(supabase, hotelId, kind))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    }
  }, [hotelId, kind])

  useEffect(() => { void load() }, [load])

  async function respond(request: HotelPartnerRequest, accept: boolean) {
    setRespondingId(request.id)
    setError(null)
    try {
      await respondToHotelPartnerRequest(supabase, request.id, accept)
      await load()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setRespondingId(null)
    }
  }

  const incoming = (requests ?? []).filter((r) => r.initiatedBy === 'partner' && r.status === 'pending')
  const outgoing = (requests ?? []).filter((r) => r.initiatedBy === 'hotel' && r.status === 'pending')

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      {error ? <p className="form-error" role="alert">{error}</p> : null}
      {requests !== null && incoming.length === 0 && outgoing.length === 0 ? (
        <p className="muted" style={{ margin: 0 }}>Nessuna richiesta in attesa.</p>
      ) : requests === null ? (
        <p className="muted" style={{ margin: 0 }}>Caricamento…</p>
      ) : (
        <>
          {incoming.length > 0 ? (
            <div style={{ display: 'grid', gap: 8 }}>
              <h3 style={{ color: 'var(--ink-2)', fontSize: 10.5, fontWeight: 700, letterSpacing: '.04em', textTransform: 'uppercase', margin: 0 }}>Ricevute</h3>
              <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: 6 }}>
                {incoming.map((request) => (
                  <li key={request.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span>{request.partnerName}{request.message ? ` · "${request.message}"` : ''}</span>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <Button variant="secondary" size="sm" disabled={respondingId === request.id} onClick={() => void respond(request, true)}>
                        <Check size={14} style={{ marginRight: 4 }} />Accetta
                      </Button>
                      <Button variant="ghost" size="sm" disabled={respondingId === request.id} onClick={() => void respond(request, false)}>
                        <X size={14} style={{ marginRight: 4 }} />Rifiuta
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {outgoing.length > 0 ? (
            <div style={{ display: 'grid', gap: 8 }}>
              <h3 style={{ color: 'var(--ink-2)', fontSize: 10.5, fontWeight: 700, letterSpacing: '.04em', textTransform: 'uppercase', margin: 0 }}>Inviate</h3>
              <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: 6 }}>
                {outgoing.map((request) => (
                  <li key={request.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <span>{request.partnerName}</span>
                    <span className="muted" style={{ fontSize: 12 }}>In attesa di risposta</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </>
      )}
    </div>
  )
}
