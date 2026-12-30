import { useEffect, useState } from 'react'
import { CalendarDays, Car, Compass, ConciergeBell, Gift, UtensilsCrossed } from 'lucide-react'
import { supabase } from '../../core/client'
import { PageState } from '../../components/PageState'
import { searchStays, type LinkedStay } from '../../core/stayLink'
import { loadReceptionHotelId, loadStayTimeline } from './api'
import type { StayTimelineItem, StayTimelineModule } from './types'

const MODULE_ICON: Record<StayTimelineModule, typeof ConciergeBell> = {
  guest_requests: ConciergeBell,
  dining: UtensilsCrossed,
  experiences: Compass,
  specials: Gift,
  transfers: Car,
}

const MODULE_LABEL: Record<StayTimelineModule, string> = {
  guest_requests: 'Room Request',
  dining: 'Ristorazione',
  experiences: 'Esperienze',
  specials: 'Specials',
  transfers: 'Transfer',
}

function formatDateRange(checkIn: string, checkOut: string): string {
  const fmt = new Intl.DateTimeFormat('it-IT', { day: 'numeric', month: 'short' })
  return `${fmt.format(new Date(checkIn))} – ${fmt.format(new Date(checkOut))}`
}

export function GuestStayTab({ propertyId }: { propertyId: string }) {
  const [hotelId, setHotelId] = useState<string | null | 'error'>(null)
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<LinkedStay[]>([])
  const [selected, setSelected] = useState<LinkedStay | null>(null)
  const [timeline, setTimeline] = useState<StayTimelineItem[]>([])
  const [timelineState, setTimelineState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle')
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    loadReceptionHotelId(supabase, propertyId)
      .then(setHotelId)
      .catch(() => setHotelId('error'))
  }, [propertyId])

  useEffect(() => {
    if (!hotelId || hotelId === 'error') { setResults([]); return }
    let cancelled = false
    const timeout = setTimeout(() => {
      searchStays(supabase, hotelId, query, 10)
        .then((stays) => { if (!cancelled) setResults(stays) })
        .catch(() => { if (!cancelled) setResults([]) })
    }, 250)
    return () => { cancelled = true; clearTimeout(timeout) }
  }, [hotelId, query])

  async function select(stay: LinkedStay) {
    setSelected(stay)
    setQuery('')
    setResults([])
    setTimelineState('loading')
    try {
      const items = await loadStayTimeline(supabase, propertyId, stay.id)
      setTimeline(items)
      setTimelineState('ready')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
      setTimelineState('error')
    }
  }

  if (hotelId === 'error') {
    return <PageState kind="error" title="Impossibile risolvere la struttura per questa ricerca." />
  }

  return (
    <div className="page-stack">
      <section className="shell-card" style={{ padding: 16 }}>
        <h2 style={{ marginTop: 0 }}>Cerca soggiorno</h2>
        <div className="stay-link-search">
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Cognome ospite…"
            disabled={!hotelId}
          />
        </div>
        {results.length > 0 ? (
          <ul className="stay-link-results">
            {results.map((stay) => (
              <li key={stay.id}>
                <button type="button" onClick={() => void select(stay)}>
                  Camera {stay.room_number} · {stay.guest_last_name} · {formatDateRange(stay.check_in_at, stay.check_out_at)}
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </section>

      {selected ? (
        <section className="shell-card" style={{ padding: 16 }}>
          <h2 style={{ marginTop: 0 }}>{selected.guest_last_name} · Camera {selected.room_number}</h2>
          <p className="muted" style={{ marginTop: -8 }}><CalendarDays size={13} style={{ verticalAlign: 'text-bottom', marginRight: 4 }} />{formatDateRange(selected.check_in_at, selected.check_out_at)}</p>

          {timelineState === 'loading' ? <PageState kind="loading" title="Caricamento soggiorno…" /> : null}
          {timelineState === 'error' ? <PageState kind="error" title="Impossibile caricare il soggiorno." description={error ?? undefined} /> : null}
          {timelineState === 'ready' ? (
            timeline.length === 0 ? (
              <p className="muted">Nessuna richiesta o prenotazione collegata a questo soggiorno.</p>
            ) : (
              <ul className="handover-list">
                {timeline.map((item) => {
                  const Icon = MODULE_ICON[item.module]
                  return (
                    <li key={`${item.module}:${item.item_id}`} className="handover-item status-open priority-media">
                      <div className="handover-item-icon"><Icon size={15} /></div>
                      <div className="handover-item-body">
                        <p className="handover-item-title">{item.title}</p>
                        {item.detail ? <p className="handover-item-detail">{item.detail}</p> : null}
                        <p className="handover-item-meta">{MODULE_LABEL[item.module]} · {item.status} · {new Date(item.occurred_at).toLocaleString('it-IT', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</p>
                      </div>
                    </li>
                  )
                })}
              </ul>
            )
          ) : null}
        </section>
      ) : null}
    </div>
  )
}
