import { useEffect, useState } from 'react'
import { CalendarClock, Gift, Globe, Mail, MapPin, Phone, Star } from 'lucide-react'
import { Card, CardBody } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { PreArrivalScreen } from '@/guest/pre-arrival-screen'
import { getPreLoginHotelLogoUrl, mintStaySessionFromReservationLink, resolveReservationLink } from '@/lib/guest-api'
import { setResolvedHotel } from '@/lib/env'
import { setGuestToken } from '@/lib/guest-token'
import { brandColorStyle } from '@/lib/brand-color'
import { useLocale } from '@/lib/i18n/locale-context'
import type { ReservationLinkInfo } from '@/lib/types'

// wa.me needs digits only -- same helper greeting.tsx already uses for the
// in-stay WhatsApp action, copied rather than imported since greeting.tsx
// takes it as a local, unexported function.
function buildWhatsappHref(phone: string | null): string | null {
  if (!phone) return null
  const digits = phone.replace(/\D/g, '')
  return digits ? `https://wa.me/${digits}` : null
}

function Centered({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-surface-2 px-4">
      <p className="max-w-sm text-center text-sm text-muted">{children}</p>
    </div>
  )
}

function BrandHeader({ info }: { info: ReservationLinkInfo }) {
  const logoUrl = getPreLoginHotelLogoUrl()
  return (
    <div className="flex items-center justify-center gap-2 border-b border-line bg-surface px-4 py-3 text-sm font-semibold text-foreground">
      <img src={logoUrl || '/icon-192.png'} alt="" className="h-6 w-6 rounded-[5px] object-contain" />
      {info.hotel_name}
    </div>
  )
}

// docs/guest-lifecycle.md step 4: the one personal link spanning pre/in/
// post, rendering by the reservation's own current phase (status).
// Resolved by resolve_reservation_link alone -- no stay/room/session
// required for the pre and post phases; the in phase bridges into the
// ordinary, unmodified in-stay app (see mintStaySessionFromReservationLink's
// own header) rather than re-implementing it here.
export function ReservationLinkScreen({ token }: { token: string }) {
  const { t, locale } = useLocale()
  type LoadState =
    | { phase: 'loading' }
    | { phase: 'not_found' }
    | { phase: 'entering' }
    | { phase: 'enter_failed'; info: ReservationLinkInfo }
    | { phase: 'ready'; info: ReservationLinkInfo }
  const [state, setState] = useState<LoadState>({ phase: 'loading' })
  const [retryNonce, setRetryNonce] = useState(0)

  // One effect, not two: resolving the link and (for the in phase) minting
  // a stay session both set state partway through, and a second effect
  // keyed off that same state would see its own dependency change under it
  // -- React tears down the "in-flight" closure's `cancelled` the moment
  // the first setState fires, so the mint's own result always arrived too
  // late to matter. Keying everything on `token` alone (stable for the
  // page's whole lifetime) avoids that self-cancellation entirely.
  useEffect(() => {
    let cancelled = false
    async function run() {
      const info = await resolveReservationLink(token).catch(() => null)
      if (cancelled) return
      if (!info || info.status === 'cancelled' || info.status === 'no_show') {
        setState({ phase: 'not_found' })
        return
      }
      setResolvedHotel(info.hotel_id, info.hotel_name, { brandColor: info.brand_color, logoPath: info.logo_path, logoUpdatedAt: info.logo_updated_at })
      if (info.status !== 'checked_in') {
        setState({ phase: 'ready', info })
        return
      }
      setState({ phase: 'entering' })
      const stayToken = await mintStaySessionFromReservationLink(token).catch(() => null)
      if (cancelled) return
      if (!stayToken) {
        setState({ phase: 'enter_failed', info })
        return
      }
      setGuestToken(stayToken)
      window.location.href = info.hotel_guest_slug ? `/${info.hotel_guest_slug}` : '/'
    }
    void run()
    return () => { cancelled = true }
  }, [token, retryNonce])

  if (state.phase === 'loading' || state.phase === 'entering') {
    return <Centered>{t('flow.loading')}</Centered>
  }
  if (state.phase === 'not_found') {
    return <Centered>{t('reservationLink.notFound')}</Centered>
  }

  const info = state.info

  return (
    <div className="min-h-screen bg-surface-2" style={brandColorStyle({ hotel_brand_color: info.brand_color })}>
      <BrandHeader info={info} />
      <div className="mx-auto w-full max-w-sm space-y-4 px-4 py-6">
        {state.phase === 'enter_failed' ? (
          <Card>
            <CardBody className="space-y-3 text-center">
              <p className="text-sm text-muted">{t('reservationLink.enterFailed')}</p>
              <Button onClick={() => { setState({ phase: 'loading' }); setRetryNonce((n) => n + 1) }}>{t('reservationLink.retry')}</Button>
            </CardBody>
          </Card>
        ) : info.status === 'upcoming' ? (
          <PreStayView info={info} />
        ) : (
          <PostStayView info={info} locale={locale} />
        )}
      </div>
    </div>
  )
}

function PreStayView({ info }: { info: ReservationLinkInfo }) {
  const { t, locale } = useLocale()
  const arrival = new Date(`${info.arrival_date}T00:00:00`)
  return (
    <>
      <div className="overflow-hidden rounded-lg border border-line">
        <div className="bg-[linear-gradient(135deg,var(--accent),color-mix(in_srgb,var(--accent)_60%,#1b0c24))] px-4 py-5">
          <p className="text-base font-extrabold text-white">{t('reservationLink.preWelcome', { name: info.guest_last_name })}</p>
          <p className="mt-1 text-sm text-white/80">{info.hotel_name}</p>
        </div>
        <div className="space-y-1 bg-white p-3 text-sm">
          <div className="flex items-start gap-2 py-1 text-muted">
            <span className="mt-0.5 shrink-0 text-accent"><CalendarClock size={14} /></span>
            <span>
              {t('reservationLink.arrivalLabel')}{' '}
              <span className="font-semibold text-foreground">
                {arrival.toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long' })}
              </span>
            </span>
          </div>
          {info.room_number ? (
            <div className="flex items-start gap-2 py-1 text-muted">
              <span className="mt-0.5 shrink-0 text-accent"><MapPin size={14} /></span>
              <span>{t('reservationLink.roomLabel')} <span className="font-semibold text-foreground">{info.room_number}</span></span>
            </div>
          ) : null}
        </div>
      </div>
      <p className="text-sm text-muted">{t('reservationLink.preIntro')}</p>
      <PreArrivalScreen />
    </>
  )
}

function PostStayView({ info, locale }: { info: ReservationLinkInfo; locale: string }) {
  const { t } = useLocale()
  const whatsappHref = buildWhatsappHref(info.hotel_phone)
  return (
    <>
      <Card>
        <CardBody className="space-y-2 text-center">
          <p className="text-base font-bold text-foreground">{t('reservationLink.postThanks', { name: info.guest_last_name })}</p>
          <p className="text-sm text-muted">{t('reservationLink.postThanksBody', { hotel: info.hotel_name })}</p>
        </CardBody>
      </Card>

      {info.hotel_website ? (
        <Card>
          <CardBody className="space-y-2">
            <p className="flex items-center gap-2 text-sm font-semibold text-foreground"><Star size={15} className="text-accent" /> {t('reservationLink.comeBackTitle')}</p>
            <p className="text-sm text-muted">{t('reservationLink.comeBackBody')}</p>
            <a href={info.hotel_website} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-sm font-semibold text-accent hover:underline">
              <Globe size={14} /> {t('reservationLink.visitWebsite')}
            </a>
          </CardBody>
        </Card>
      ) : null}

      <Card>
        <CardBody className="space-y-2">
          <p className="flex items-center gap-2 text-sm font-semibold text-foreground"><Gift size={15} className="text-accent" /> {t('reservationLink.lostItemsTitle')}</p>
          <p className="text-sm text-muted">{t('reservationLink.lostItemsBody')}</p>
          <div className="flex flex-wrap gap-3 pt-1">
            {info.hotel_phone ? (
              <a href={`tel:${info.hotel_phone}`} className="inline-flex items-center gap-1.5 text-sm font-semibold text-accent hover:underline">
                <Phone size={14} /> {info.hotel_phone}
              </a>
            ) : null}
            {whatsappHref ? (
              <a href={whatsappHref} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-sm font-semibold text-accent hover:underline">
                WhatsApp
              </a>
            ) : null}
            {info.hotel_email ? (
              <a href={`mailto:${info.hotel_email}`} className="inline-flex items-center gap-1.5 text-sm font-semibold text-accent hover:underline">
                <Mail size={14} /> {info.hotel_email}
              </a>
            ) : null}
          </div>
        </CardBody>
      </Card>

      <p className="text-center text-xs text-muted">
        {new Date(`${info.departure_date}T00:00:00`).toLocaleDateString(locale, { day: 'numeric', month: 'long', year: 'numeric' })}
      </p>
    </>
  )
}
