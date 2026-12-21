import { useEffect, useState } from 'react'
import { Card, CardBody } from '@/components/ui/card'
import { StatusBadge } from '@/components/ui/badge'
import { cancelExperienceReservation, fetchExperiencesCatalog, isInvalidSessionError, listMyExperienceReservations } from '@/lib/guest-api'
import { QuoteSummary } from '@homisuite/ui'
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
  const bucket = STATUS_BUCKET[reservation.confirmation_status]
  const cancellable = isCancellable(reservation)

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

  return (
    <Card>
      <CardBody>
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-sm font-semibold text-foreground">{experienceName}</p>
            <QuoteSummary quote={reservation.accepted_quote} locale={locale} labels={{
              duration: t('experiences.duration'), total: t('experiences.totalPrice'), policy: t('experiences.policy'),
            }} />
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
      </CardBody>
    </Card>
  )
}
