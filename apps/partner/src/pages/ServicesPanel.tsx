import { useState } from 'react'
import { Button, QuoteSummary, useUndo, type AcceptedQuote } from '@homisuite/ui'
import { supabase } from '../lib/supabase'

export type Service = {
  module: 'dining' | 'experiences' | 'specials'
  item: string
  name: string
  hotel: string
  rate: number | null
  method: string
  basis: string
}
export type RequestRow = {
  module: 'experiences' | 'specials'
  item: string
  id: string
  guest: string
  day: string | null
  at_time: string | null
  amount: number
  status: string
  quote: AcceptedQuote | null
  total: number | null
  note: string | null
}

const labels: Record<string, string> = {
  confirmed: 'Confermata', declined: 'Rifiutata', cancelled: 'Annullata',
  in_progress: 'In corso', completed: 'Completata',
}
export function ServicesPanel({ catalog, requests, reload }: {
  catalog: Service[]
  requests: RequestRow[]
  reload: () => Promise<void>
}) {
  const pushUndo = useUndo()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function decide(row: RequestRow, accept: boolean) {
    setBusy(true)
    setError('')
    const args = { p_module: row.module, p_id: row.id, p_accept: accept }
    try {
      const { data, error } = await supabase.rpc('partner_decide', args)
      if (error) throw error
      pushUndo({ message: accept ? 'Richiesta confermata' : 'Richiesta rifiutata', undo: async () => {
        const { error } = await supabase.rpc('partner_decide', { ...args, p_undo: data })
        if (error) throw error
        await reload()
      } })
    } catch (cause) {
      setError((cause as Error)?.message === 'capacity_exceeded' ? 'Capacità esaurita.' : 'Risposta non salvata. Verifica lo stato e riprova.')
    } finally {
      setBusy(false)
      await reload()
    }
  }

  return <section>
    {error && <p role="alert">{error}</p>}
    {catalog.map(c => <p key={c.item}>
      <strong>{c.name}</strong> · {c.hotel} · Commissione {c.rate == null ? '—' :
        c.rate + (c.method === 'percentage' ? '%' : ' €') + (c.basis === 'per_guest' ? ' per ospite' : ' sul totale')}
    </p>)}
    {catalog[0]?.module !== 'dining' && [true, false].map(pending => {
      const rows = requests.filter(r => ['pending', 'requested'].includes(r.status) === pending)
      return <section key={String(pending)}>
        <h2>{pending ? 'In arrivo' : 'Storico'} ({rows.length})</h2>
        {rows.map(r => {
          const service = catalog.find(c => c.item === r.item)
          return <article className="partner-service" key={r.id}>
            <strong>{service?.name} · {service?.hotel}</strong>
            <p>{r.guest} · × {r.amount} · {r.day} {r.at_time?.slice(0,5)}</p>
            {r.quote ? <QuoteSummary quote={r.quote} /> : r.total != null && <p>{r.total.toFixed(2)} €</p>}
            {r.note && <p>{r.note}</p>}
            {pending ? <>
              <Button variant="secondary" disabled={busy} onClick={() => void decide(r,false)}>Rifiuta</Button>{' '}
              <Button disabled={busy} onClick={() => void decide(r,true)}>Conferma</Button>
            </> : <strong>{labels[r.status] ?? r.status}</strong>}
          </article>
        })}
      </section>
    })}
  </section>
}
