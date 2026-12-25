import { useEffect, useState, type ReactNode } from 'react'
import { CalendarClock, MapPin, Users } from 'lucide-react'
import { Card, CardBody } from '@/components/ui/card'
import { cn } from '@/lib/cn'
import {
  getDiningReservationTracking,
  getExperienceReservationTracking,
  getSpecialOrderTracking,
  getTransferRequestTracking,
} from '@/lib/guest-api'
import { useLocale } from '@/lib/i18n/locale-context'
import type { TranslationKey } from '@/lib/i18n/dictionaries'
import type {
  DiningReservationStatus,
  DiningReservationTracking,
  ExperienceReservationStatus,
  ExperienceReservationTracking,
  SpecialOrderStatus,
  SpecialOrderTracking,
  TransferRequestTracking,
} from '@/lib/types'

const POLL_INTERVAL_MS = 15_000

export type PreArrivalTrackingModule = 'transfers' | 'dining' | 'experiences' | 'specials'

type Tracking =
  | { module: 'transfers'; data: TransferRequestTracking }
  | { module: 'dining'; data: DiningReservationTracking }
  | { module: 'experiences'; data: ExperienceReservationTracking }
  | { module: 'specials'; data: SpecialOrderTracking }

const MODULE_TITLE_KEY: Record<PreArrivalTrackingModule, TranslationKey> = {
  transfers: 'directory.transfers',
  dining: 'directory.dining',
  experiences: 'directory.experiences',
  specials: 'directory.specials',
}

// A simpler sibling of transfer-tracking.tsx: these four requests mostly
// have no driver/trip info to show, just a status and the basics -- so
// one card shape covers all four instead of several near-identical files.
// Transfer is the exception (it does carry driver info once accepted),
// handled as its own case in TrackingCard below.
export function PreArrivalTrackingPage({ module, id }: { module: PreArrivalTrackingModule; id: string }) {
  const { t } = useLocale()
  type LoadState =
    | { phase: 'loading' }
    | { phase: 'error' }
    | { phase: 'not_found' }
    | { phase: 'ready'; tracking: Tracking }
  const [state, setState] = useState<LoadState>({ phase: 'loading' })

  useEffect(() => {
    let cancelled = false

    async function load() {
      try {
        const data =
          module === 'transfers' ? await getTransferRequestTracking(id)
          : module === 'dining' ? await getDiningReservationTracking(id)
          : module === 'experiences' ? await getExperienceReservationTracking(id)
          : await getSpecialOrderTracking(id)
        if (cancelled) return
        setState(data ? { phase: 'ready', tracking: { module, data } as Tracking } : { phase: 'not_found' })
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
  }, [module, id])

  return (
    <div className="flex min-h-screen flex-col items-center bg-surface-2 px-4 py-8">
      <div className="w-full max-w-sm space-y-4">
        <div className="flex items-center justify-center gap-2 text-sm font-semibold text-foreground">
          <img src="/icon-192.png" alt="" className="h-6 w-6 rounded-[5px]" />
          Homisuite · {t(MODULE_TITLE_KEY[module])}
        </div>

        {state.phase === 'loading' ? (
          <p className="text-center text-sm text-muted">{t('flow.loading')}</p>
        ) : state.phase === 'error' || state.phase === 'not_found' ? (
          <p className="max-w-sm text-center text-sm text-muted">{t('prearrival.trackingNotFound')}</p>
        ) : (
          <TrackingCard tracking={state.tracking} />
        )}
      </div>
    </div>
  )
}

const STATUS_COLOR: Record<string, string> = {
  pending: 'bg-wait-bg text-wait-ink border-wait-line',
  new: 'bg-wait-bg text-wait-ink border-wait-line',
  requested: 'bg-wait-bg text-wait-ink border-wait-line',
  scheduled: 'bg-wait-bg text-wait-ink border-wait-line',
  awaiting_taxi: 'bg-wait-bg text-wait-ink border-wait-line',
  accepted: 'bg-prog-bg text-prog-ink border-prog-line',
  assigned: 'bg-prog-bg text-prog-ink border-prog-line',
  in_progress: 'bg-prog-bg text-prog-ink border-prog-line',
  confirmed: 'bg-ok-bg text-ok-ink border-ok-bg',
  completed: 'bg-done-bg text-done-ink border-done-line',
  unavailable: 'bg-bad-bg text-bad-ink border-bad-bg',
  declined: 'bg-bad-bg text-bad-ink border-bad-bg',
  rejected: 'bg-bad-bg text-bad-ink border-bad-bg',
  rejected_by_taxi: 'bg-bad-bg text-bad-ink border-bad-bg',
  cancelled: 'bg-off-bg text-off-ink border-off-line',
}

function statusBadge(label: string, status: string) {
  return (
    <span className={cn('inline-flex items-center gap-1.5 whitespace-nowrap rounded-sm border px-2.5 py-1 text-[0.65625rem] font-bold uppercase tracking-wide', STATUS_COLOR[status] ?? STATUS_COLOR.pending)}>
      <span className="h-1.5 w-1.5 rounded-full bg-current" />
      {label}
    </span>
  )
}

function TrackingCard({ tracking }: { tracking: Tracking }) {
  const { t, locale } = useLocale()

  if (tracking.module === 'transfers') {
    const d = tracking.data
    const when = new Date(`${d.transfer_date}T${d.transfer_time}`)
    return (
      <Card>
        <CardBody className="space-y-4">
          <Header
            name={`${d.guest_first_name} ${d.guest_last_name}`}
            hotelName={d.hotel_name}
            badge={statusBadge(t(`prearrivalStatus.transfer.${d.status}`), d.status)}
          />
          <Details>
            <DetailRow icon={CalendarClock}>
              {when.toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long' })}
              {' · '}{d.transfer_time.slice(0, 5)}
            </DetailRow>
            <DetailRow icon={Users}>{d.pax}</DetailRow>
            <DetailRow icon={MapPin}>{d.route_from} → {d.route_to}</DetailRow>
          </Details>
          {d.driver_name ? (
            <div className="space-y-1 rounded-md bg-surface-2 p-3 text-sm">
              <p className="font-medium text-foreground">{d.driver_name}</p>
              {d.driver_vehicle_info ? <p className="text-xs text-muted">{d.driver_vehicle_info}</p> : null}
              {d.driver_phone ? (
                <a href={`tel:${d.driver_phone}`} className="text-xs font-medium text-accent hover:underline">{d.driver_phone}</a>
              ) : null}
            </div>
          ) : null}
        </CardBody>
      </Card>
    )
  }

  if (tracking.module === 'dining') {
    const d = tracking.data
    const status: DiningReservationStatus = d.confirmation_status
    const when = new Date(`${d.reservation_date}T${d.reservation_time}`)
    return (
      <Card>
        <CardBody className="space-y-4">
          <Header name={d.guest_name} hotelName={d.hotel_name} badge={statusBadge(t(`prearrivalStatus.dining.${status}`), status)} />
          <Details>
            <DetailRow icon={CalendarClock}>
              {when.toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long' })}
              {' · '}{d.reservation_time.slice(0, 5)}
            </DetailRow>
            <DetailRow icon={Users}>{d.party_size}</DetailRow>
            {d.restaurant_name ? <p className="text-xs text-muted">{d.restaurant_name}</p> : null}
          </Details>
        </CardBody>
      </Card>
    )
  }

  if (tracking.module === 'experiences') {
    const d = tracking.data
    const status: ExperienceReservationStatus = d.confirmation_status
    const when = new Date(`${d.reservation_date}T${d.reservation_time}`)
    return (
      <Card>
        <CardBody className="space-y-4">
          <Header name={d.guest_name} hotelName={d.hotel_name} badge={statusBadge(t(`prearrivalStatus.experience.${status}`), status)} />
          <Details>
            <DetailRow icon={CalendarClock}>
              {when.toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long' })}
              {' · '}{d.reservation_time.slice(0, 5)}
            </DetailRow>
            <DetailRow icon={Users}>{d.party_size}</DetailRow>
            {d.experience_name ? <p className="text-xs text-muted">{d.experience_name}</p> : null}
          </Details>
        </CardBody>
      </Card>
    )
  }

  const d = tracking.data
  const status: SpecialOrderStatus = d.status
  return (
    <Card>
      <CardBody className="space-y-4">
        <Header name={d.guest_name} hotelName={d.hotel_name} badge={statusBadge(t(`prearrivalStatus.special.${status}`), status)} />
        <Details>
          {d.requested_date ? (
            <DetailRow icon={CalendarClock}>
              {new Date(d.requested_date).toLocaleDateString(locale, { day: 'numeric', month: 'long' })}
              {d.requested_time ? ` · ${d.requested_time.slice(0, 5)}` : ''}
            </DetailRow>
          ) : null}
          {d.quantity ? <DetailRow icon={Users}>{d.quantity}</DetailRow> : null}
          {d.special_name ? <p className="text-xs text-muted">{d.special_name}</p> : null}
        </Details>
      </CardBody>
    </Card>
  )
}

function Header({ name, hotelName, badge }: { name: string; hotelName: string; badge: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <div>
        <p className="text-base font-semibold text-foreground">{name}</p>
        <p className="text-xs text-muted">{hotelName}</p>
      </div>
      {badge}
    </div>
  )
}

function Details({ children }: { children: ReactNode }) {
  return <div className="space-y-2 border-t border-line pt-3 text-sm text-foreground">{children}</div>
}

function DetailRow({ icon: Icon, children }: { icon: typeof CalendarClock; children: ReactNode }) {
  return (
    <div className="flex items-center gap-2">
      <Icon size={15} className="shrink-0 text-muted" />
      <span>{children}</span>
    </div>
  )
}
