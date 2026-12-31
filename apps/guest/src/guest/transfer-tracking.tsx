import { useEffect, useState } from 'react'
import { Car, Clock, CreditCard, MapPin, Phone } from 'lucide-react'
import { Card, CardBody } from '@/components/ui/card'
import { cn } from '@/lib/cn'
import { createTransferPaymentSession, getTransferTracking } from '@/lib/guest-api'
import type { TransferTracking, TransferTrackingStatus } from '@/lib/types'

const POLL_INTERVAL_MS = 15_000

const STATUS_LABEL: Record<TransferTrackingStatus, string> = {
  awaiting_taxi: 'In attesa di conferma',
  confirmed: 'Confermato',
  rejected_by_taxi: 'Non disponibile',
  assigned: 'Autista assegnato',
  in_progress: 'In corso',
  completed: 'Completato',
  cancelled: 'Annullato',
}

const STATUS_COLOR: Record<TransferTrackingStatus, string> = {
  awaiting_taxi: 'bg-wait-bg text-wait-ink border-wait-line',
  confirmed: 'bg-ok-bg text-ok-ink border-ok-bg',
  rejected_by_taxi: 'bg-bad-bg text-bad-ink border-bad-bg',
  assigned: 'bg-prog-bg text-prog-ink border-prog-line',
  in_progress: 'bg-prog-bg text-prog-ink border-prog-line',
  completed: 'bg-done-bg text-done-ink border-done-line',
  cancelled: 'bg-off-bg text-off-ink border-off-line',
}

// The public link is just /trasferimento/<transfers.id> on this same
// guest.homisuite.com deployment (see App.tsx) -- no login, no hotel slug
// needed, since get_transfer_tracking already returns the hotel name.
export function TransferTrackingPage({ transferId }: { transferId: string }) {
  type LoadState =
    | { phase: 'loading' }
    | { phase: 'error' }
    | { phase: 'not_found' }
    | { phase: 'ready'; tracking: TransferTracking }
  const [state, setState] = useState<LoadState>({ phase: 'loading' })

  useEffect(() => {
    let cancelled = false

    async function load() {
      try {
        const result = await getTransferTracking(transferId)
        if (cancelled) return
        setState(result ? { phase: 'ready', tracking: result } : { phase: 'not_found' })
      } catch {
        if (!cancelled) setState({ phase: 'error' })
      }
    }

    load()
    const interval = setInterval(load, POLL_INTERVAL_MS)
    return () => {
      cancelled = true
      clearInterval(interval)
    }
  }, [transferId])

  return (
    <div className="flex min-h-screen flex-col items-center bg-surface-2 px-4 py-8">
      <div className="w-full max-w-sm space-y-4">
        <div className="flex items-center justify-center gap-2 text-sm font-semibold text-foreground">
          <img src="/icon-192.png" alt="" className="h-6 w-6 rounded-[5px]" />
          Homisuite · Trasferimento
        </div>

        {state.phase === 'loading' ? (
          <p className="text-center text-sm text-muted">Caricamento…</p>
        ) : state.phase === 'error' || state.phase === 'not_found' ? (
          <p className="max-w-sm text-center text-sm text-muted">
            Link non valido o trasferimento non trovato.
          </p>
        ) : (
          <TrackingCard transferId={transferId} tracking={state.tracking} />
        )}
      </div>
    </div>
  )
}

function TrackingCard({ transferId, tracking }: { transferId: string; tracking: TransferTracking }) {
  const when = new Date(`${tracking.transfer_date}T${tracking.transfer_time}`)
  const [payState, setPayState] = useState<'idle' | 'opening' | 'error'>('idle')

  async function payNow() {
    setPayState('opening')
    try {
      const url = await createTransferPaymentSession(transferId)
      window.location.href = url
    } catch {
      setPayState('error')
    }
  }

  return (
    <Card>
      <CardBody className="space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-base font-semibold text-foreground">
              {tracking.guest_first_name} {tracking.guest_last_name}
            </p>
            <p className="text-xs text-muted">{tracking.hotel_name}</p>
          </div>
          <span className={cn('inline-flex items-center gap-1.5 whitespace-nowrap rounded-sm border px-2.5 py-1 text-[0.65625rem] font-bold uppercase tracking-wide', STATUS_COLOR[tracking.status])}>
            <span className="h-1.5 w-1.5 rounded-full bg-current" />
            {STATUS_LABEL[tracking.status]}
          </span>
        </div>

        <div className="space-y-2 border-t border-line pt-3 text-sm text-foreground">
          <div className="flex items-center gap-2">
            <Clock size={15} className="shrink-0 text-muted" />
            <span>
              {when.toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' })}
              {' · '}{tracking.transfer_time.slice(0, 5)}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <MapPin size={15} className="shrink-0 text-muted" />
            <span>{tracking.route_from} → {tracking.route_to}</span>
          </div>
        </div>

        {tracking.driver_name ? (
          <div className="space-y-1.5 rounded-md bg-surface-2 p-3 text-sm">
            <p className="flex items-center gap-2 font-medium text-foreground">
              <Car size={15} className="shrink-0 text-muted" /> {tracking.driver_name}
            </p>
            {tracking.driver_vehicle_info ? <p className="pl-[23px] text-xs text-muted">{tracking.driver_vehicle_info}</p> : null}
            {tracking.driver_phone ? (
              <div className="flex items-center gap-2 pl-[23px]">
                <a href={`tel:${tracking.driver_phone}`} className="flex items-center gap-1.5 text-xs font-medium text-accent hover:underline">
                  <Phone size={13} /> {tracking.driver_phone}
                </a>
                <a
                  href={`https://wa.me/${tracking.driver_phone.replace(/\D/g, '')}`}
                  target="_blank"
                  rel="noreferrer"
                  aria-label="Scrivi su WhatsApp"
                  className="ml-auto flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-ok-bg text-ok-ink"
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M21 11.5a8.5 8.5 0 0 1-12.4 7.5L3 20l1.1-5.4A8.5 8.5 0 1 1 21 11.5z" />
                  </svg>
                </a>
              </div>
            ) : null}
          </div>
        ) : null}

        {tracking.price != null && tracking.taxi_company_payment_mode && tracking.taxi_company_payment_mode !== 'cash_only' ? (
          <div className="space-y-2 rounded-md bg-surface-2 p-3 text-sm">
            <div className="flex items-center justify-between">
              <p className="flex items-center gap-2 font-medium text-foreground">
                <CreditCard size={15} className="shrink-0 text-muted" /> Pagamento
              </p>
              <span className={cn(
                'rounded-sm px-2 py-0.5 text-[0.65625rem] font-bold uppercase tracking-wide',
                tracking.payment_status === 'paid' ? 'bg-ok-bg text-ok-ink' : 'bg-wait-bg text-wait-ink',
              )}>
                {tracking.payment_status === 'paid' ? 'Pagato' : 'Da pagare'}
              </span>
            </div>
            <p className="pl-[23px] text-base font-semibold text-foreground">
              {tracking.price.toLocaleString('it-IT', { style: 'currency', currency: 'EUR' })}
            </p>
            {tracking.payment_status === 'paid' ? (
              <p className="pl-[23px] text-xs text-muted">
                Pagato{tracking.payment_method === 'online' ? ' online' : tracking.payment_method === 'cash' ? ' in contanti' : tracking.payment_method === 'card_pos' ? ' con POS a bordo' : ''}.
              </p>
            ) : (
              <div className="pl-[23px] space-y-1.5">
                <button
                  type="button"
                  onClick={() => void payNow()}
                  disabled={payState === 'opening'}
                  className="rounded-sm bg-accent px-3 py-2 text-xs font-semibold text-accent-ink disabled:opacity-60"
                >
                  {payState === 'opening' ? 'Apertura…' : 'Paga ora'}
                </button>
                {payState === 'error' ? (
                  <p className="text-xs text-bad-ink">Non è stato possibile avviare il pagamento. Riprova, oppure paga in contanti o POS a bordo.</p>
                ) : (
                  <p className="text-xs text-muted">Puoi anche pagare in contanti o POS a bordo, a fine corsa.</p>
                )}
              </div>
            )}
          </div>
        ) : null}

        {tracking.trip_completed_at ? (
          <p className="text-xs text-muted">
            Corsa completata alle {new Date(tracking.trip_completed_at).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })}.
          </p>
        ) : tracking.trip_started_at ? (
          <p className="text-xs text-muted">
            Corsa avviata alle {new Date(tracking.trip_started_at).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })}.
          </p>
        ) : null}
      </CardBody>
    </Card>
  )
}
