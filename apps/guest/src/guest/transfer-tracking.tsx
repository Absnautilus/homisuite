import { useEffect, useState } from 'react'
import { Car, Clock, MapPin, Phone } from 'lucide-react'
import { Card, CardBody } from '@/components/ui/card'
import { cn } from '@/lib/cn'
import { getTransferTracking } from '@/lib/guest-api'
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
          <TrackingCard tracking={state.tracking} />
        )}
      </div>
    </div>
  )
}

function TrackingCard({ tracking }: { tracking: TransferTracking }) {
  const when = new Date(`${tracking.transfer_date}T${tracking.transfer_time}`)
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
              <a href={`tel:${tracking.driver_phone}`} className="flex items-center gap-2 pl-[23px] text-xs font-medium text-accent hover:underline">
                <Phone size={13} /> {tracking.driver_phone}
              </a>
            ) : null}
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
