import { useState } from 'react'
import { Button, QuoteSummary, useUndo, type AcceptedQuote } from '@homisuite/ui'
import { supabase } from '../lib/supabase'
import { PAYMENT_METHOD_LABELS, type TransferPaymentMethod } from '../types'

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
  payment_status: 'unpaid' | 'paid'
  payment_method: TransferPaymentMethod | null
  payment_link_url: string | null
  partner_payment_mode: string
}

const labels: Record<string, string> = {
  confirmed: 'Confermata', declined: 'Rifiutata', cancelled: 'Annullata',
  in_progress: 'In corso', completed: 'Completata',
}

// Once declined/cancelled there's nothing to collect; before 'confirmed'
// the booking might still not happen at all. Mirrors TransfersPanel's own
// PAYABLE_STATUSES reasoning for the equivalent point in that module's
// lifecycle.
const PAYABLE_STATUSES = new Set(['confirmed', 'in_progress', 'completed'])
export function ServicesPanel({ catalog, requests, reload }: {
  catalog: Service[]
  requests: RequestRow[]
  reload: () => Promise<void>
}) {
  const pushUndo = useUndo()
  const [busy, setBusy] = useState(false)
  const [paymentBusyId, setPaymentBusyId] = useState<string | null>(null)
  const [error, setError] = useState('')

  async function markPaid(row: RequestRow, method: 'cash' | 'card_pos') {
    setPaymentBusyId(row.id)
    setError('')
    try {
      const { error } = await supabase.rpc('partner_set_item_payment', { p_module: row.module, p_id: row.id, p_paid: true, p_method: method })
      if (error) throw error
      await reload()
      pushUndo({ message: `Segnato come pagato (${PAYMENT_METHOD_LABELS[method]}).`, undo: async () => {
        const { error } = await supabase.rpc('partner_set_item_payment', { p_module: row.module, p_id: row.id, p_paid: false })
        if (error) throw error
        await reload()
      } })
    } catch {
      setError('Non è stato possibile registrare il pagamento. Riprova.')
    } finally {
      setPaymentBusyId(null)
    }
  }

  async function unmarkPaid(row: RequestRow) {
    setPaymentBusyId(row.id)
    setError('')
    const previousMethod = row.payment_method
    try {
      const { error } = await supabase.rpc('partner_set_item_payment', { p_module: row.module, p_id: row.id, p_paid: false })
      if (error) throw error
      await reload()
      if (previousMethod === 'cash' || previousMethod === 'card_pos')
        pushUndo({ message: 'Pagamento annullato.', undo: async () => {
          const { error } = await supabase.rpc('partner_set_item_payment', { p_module: row.module, p_id: row.id, p_paid: true, p_method: previousMethod })
          if (error) throw error
          await reload()
        } })
    } catch {
      setError('Non è stato possibile annullare il pagamento. Riprova.')
    } finally {
      setPaymentBusyId(null)
    }
  }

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
            {r.total != null && PAYABLE_STATUSES.has(r.status) ? (
              <p>
                <span className={`partner-badge payment-${r.payment_status}`}>
                  {r.payment_status === 'paid'
                    ? `Pagato${r.payment_method ? ` · ${PAYMENT_METHOD_LABELS[r.payment_method]}` : ''}`
                    : r.partner_payment_mode === 'stripe_connect' ? 'Da pagare · atteso via Stripe' : 'Da pagare'}
                </span>
              </p>
            ) : null}
            {r.total != null && PAYABLE_STATUSES.has(r.status) ? (
              r.payment_status === 'paid' ? (
                <Button variant="secondary" size="sm" disabled={paymentBusyId === r.id} onClick={() => void unmarkPaid(r)}>
                  Annulla pagamento
                </Button>
              ) : (
                <>
                  <Button variant="secondary" size="sm" disabled={paymentBusyId === r.id} onClick={() => void markPaid(r, 'cash')}>
                    Incassato · Contanti
                  </Button>{' '}
                  <Button variant="secondary" size="sm" disabled={paymentBusyId === r.id} onClick={() => void markPaid(r, 'card_pos')}>
                    Incassato · POS
                  </Button>
                </>
              )
            ) : null}
          </article>
        })}
      </section>
    })}
  </section>
}
