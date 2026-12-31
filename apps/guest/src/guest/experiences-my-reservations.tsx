import { useEffect, useState } from 'react'
import { CreditCard } from 'lucide-react'
import { Card, CardBody } from '@/components/ui/card'
import { StatusBadge } from '@/components/ui/badge'
import {
  cancelExperienceReservation,
  createItemPaymentSession,
  fetchExperiencesCatalog,
  isInvalidSessionError,
  listMyExperienceReservations,
} from '@/lib/guest-api'
import { QuoteSummary } from '@homisuite/ui'
import { cn } from '@/lib/cn'
import { useLocale } from '@/lib/i18n/locale-context'
import type { Experience, ExperienceReservation, ExperienceReservationStatus } from '@/lib/types'

const POLL_INTERVAL_MS = 12_000

// experience_reservation_requests' 4-state vocabulary maps straight onto
// StatusBadge's 4 buckets, one to one -- unlike Dining's own, richer
// vocabulary (dining-my-reservations.tsx's STATUS_BUCKET), no remapping
// table needed here.
const STATUS_BUCKET: Record<ExperienceReservationStatus, 'requested' | 'completed' | 'cancelled'> = {
  pending: 'requested',
  confirmed: 'completed',
  declined: 'cancelled',
  cancelled: 'cancelled',
}

// Mirrors cancel_experience_reservation's own WHERE clause -- not already
// cancelled/declined, and not already in the past -- so the button only
// ever shows when the RPC would actually succeed.
function isCancellable(reservation: ExperienceReservation): boolean {
  const today = new Date().toISOString().slice(0, 10)
  return reservation.confirmation_status !== 'cancelled' && reservation.confirmation_status !== 'declined' && reservation.reservation_date >= today
}

export function ExperiencesMyReservations({ token, onSessionExpired }: { token: string; onSessionExpired: () => void }) {
  const { t } = useLocale()
  const [reservations, setReservations] = useState<ExperienceReservation[] | null>(null)
  const [experiences, setExperiences] = useState<Experience[]>([])
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    fetchExperiencesCatalog()
      .then(({ experiences }) => setExperiences(experiences))
      .catch(() => {
        // the cards still work without a resolved experience name, just less useful
      })
  }, [])

  useEffect(() => {
    let cancelled = false

    async function load() {
      try {
        const data = await listMyExperienceReservations(token)
        if (!cancelled) setReservations(data)
      } catch (cause) {
        if (isInvalidSessionError(cause)) {
          onSessionExpired()
          return
        }
        if (!cancelled) setError(t('experiences.loadReservationsError'))
      }
    }

    // No anon-safe Realtime subscription exists for this table yet (guest
    // reads go through list_my_experience_reservations, not direct RLS) --
    // same polling fallback dining-my-reservations.tsx already uses, so a
    // guest still sees a staff/partner confirm or decline without a manual
    // refresh.
    load()
    const interval = setInterval(load, POLL_INTERVAL_MS)
    return () => {
      cancelled = true
      clearInterval(interval)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token])

  const experienceName = (id: string) => experiences.find((e) => e.id === id)?.name ?? ''

  if (error) return <p className="text-center text-sm text-bad-ink">{error}</p>
  if (!reservations) return <p className="text-center text-sm text-muted">{t('flow.loading')}</p>
  if (reservations.length === 0) return <p className="text-center text-sm text-muted">{t('experiences.myReservationsEmpty')}</p>

  return (
    <div className="space-y-3">
      {reservations.map((reservation) => (
        <ReservationCard
          key={reservation.id}
          reservation={reservation}
          experienceName={experienceName(reservation.experience_id)}
          token={token}
          onSessionExpired={onSessionExpired}
          onCancelled={(updated) => {
            setReservations((prev) => prev?.map((r) => (r.id === updated.id ? updated : r)) ?? null)
          }}
        />
      ))}
    </div>
  )
}

function formatDate(iso: string, locale: string): string {
  return new Date(`${iso}T00:00:00`).toLocaleDateString(locale, { day: '2-digit', month: 'long' })
}

// Mirrors create-item-payment-session's own gross-price formula
// (loadExperience in supabase/functions/create-item-payment-session) so the
// guest sees the same amount the Checkout Session will actually charge,
// including any discount/surcharge staff added after the original quote --
// reservation.accepted_quote.total can't be used here since it's fixed at
// booking time and never reflects those later adjustments.
function experienceTotal(reservation: ExperienceReservation): number | null {
  if (reservation.unit_price == null) return null
  const multiplier = reservation.accepted_quote?.tier?.mode === 'group' ? 1 : reservation.party_size
  return reservation.unit_price * multiplier - reservation.discount_amount + reservation.surcharge_amount
}

// Once confirmed there's a real booking to collect on; before that it
// might still be declined. Mirrors TransfersPanel's own PAYABLE_STATUSES
// reasoning, narrowed to this module's only non-terminal positive status.
const PAYABLE_STATUSES = new Set<ExperienceReservationStatus>(['confirmed'])

function ReservationCard({ reservation, experienceName, token, onSessionExpired, onCancelled }: {
  reservation: ExperienceReservation
  experienceName: string
  token: string
  onSessionExpired: () => void
  onCancelled: (updated: ExperienceReservation) => void
}) {
  const { t, locale } = useLocale()
  const [cancelling, setCancelling] = useState(false)
  const [cancelError, setCancelError] = useState<string | null>(null)
  const [payState, setPayState] = useState<'idle' | 'opening' | 'error'>('idle')
  const bucket = STATUS_BUCKET[reservation.confirmation_status]
  const cancellable = isCancellable(reservation)
  const total = experienceTotal(reservation)

  async function handleCancel() {
    setCancelling(true)
    setCancelError(null)
    try {
      const updated = await cancelExperienceReservation(token, reservation.id)
      onCancelled(updated)
    } catch (cause) {
      if (isInvalidSessionError(cause)) {
        onSessionExpired()
        return
      }
      setCancelError(t('experiences.cancelError'))
    } finally {
      setCancelling(false)
    }
  }

  async function payNow() {
    setPayState('opening')
    try {
      const url = await createItemPaymentSession('experiences', reservation.id)
      window.location.href = url
    } catch {
      setPayState('error')
    }
  }

  return (
    <Card>
      <CardBody>
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-sm font-semibold text-foreground">{experienceName}</p>
            <QuoteSummary quote={reservation.accepted_quote} locale={locale} />
            <p className="mt-0.5 text-xs text-muted">
              {formatDate(reservation.reservation_date, locale)} · {reservation.reservation_time.slice(0, 5)} · {t('experiences.pax')} {reservation.party_size}
            </p>
          </div>
          <div className="flex shrink-0 flex-col items-end gap-1.5">
            <StatusBadge status={bucket} label={t(`experiences.myStatus.${bucket}`)} />
            {cancellable && (
              <button type="button" disabled={cancelling} onClick={() => void handleCancel()} className="cursor-pointer text-xs text-muted hover:text-bad-ink disabled:cursor-wait">
                {t('status.cancel')}
              </button>
            )}
          </div>
        </div>
        {cancelError && <p className="mt-1.5 text-xs text-bad-ink">{cancelError}</p>}

        {total != null && total > 0 && PAYABLE_STATUSES.has(reservation.confirmation_status) ? (
          <div className="mt-3 space-y-2 rounded-md bg-surface-2 p-3 text-sm">
            <div className="flex items-center justify-between">
              <p className="flex items-center gap-2 font-medium text-foreground">
                <CreditCard size={15} className="shrink-0 text-muted" /> {t('payment.title')}
              </p>
              <span className={cn(
                'rounded-sm px-2 py-0.5 text-[0.65625rem] font-bold uppercase tracking-wide',
                reservation.payment_status === 'paid' ? 'bg-ok-bg text-ok-ink' : 'bg-wait-bg text-wait-ink',
              )}>
                {reservation.payment_status === 'paid' ? t('payment.paid') : t('payment.unpaid')}
              </span>
            </div>
            <p className="pl-[23px] text-base font-semibold text-foreground">
              {total.toLocaleString(locale, { style: 'currency', currency: 'EUR' })}
            </p>
            {reservation.payment_status === 'paid' ? (
              <p className="pl-[23px] text-xs text-muted">
                {reservation.payment_method
                  ? t('payment.paidWith', { method: t(`payment.method${reservation.payment_method === 'card_pos' ? 'Pos' : reservation.payment_method === 'online' ? 'Online' : 'Cash'}`) })
                  : t('payment.paid')}
              </p>
            ) : (
              <div className="pl-[23px] space-y-1.5">
                <button
                  type="button"
                  onClick={() => void payNow()}
                  disabled={payState === 'opening'}
                  className="rounded-sm bg-accent px-3 py-2 text-xs font-semibold text-accent-ink disabled:opacity-60"
                >
                  {payState === 'opening' ? t('payment.opening') : t('payment.payNow')}
                </button>
                {payState === 'error' && <p className="text-xs text-bad-ink">{t('payment.error')}</p>}
              </div>
            )}
          </div>
        ) : null}
      </CardBody>
    </Card>
  )
}
