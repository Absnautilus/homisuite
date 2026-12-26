import { useEffect, useState } from 'react'
import { CalendarClock, Gift, Globe, Mail, MapPin, Phone, Star, Tag } from 'lucide-react'
import { Card, CardBody } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { FieldGroup, Label, Textarea } from '@/components/ui/field'
import { PreArrivalScreen } from '@/guest/pre-arrival-screen'
import { getPreLoginHotelLogoUrl, mintStaySessionFromReservationLink, resolveReservationLink, submitReservationFeedback } from '@/lib/guest-api'
import { setResolvedHotel } from '@/lib/env'
import { setGuestToken } from '@/lib/guest-token'
import { brandColorStyle } from '@/lib/brand-color'
import { useLocale } from '@/lib/i18n/locale-context'
import type { TranslationKey } from '@/lib/i18n/dictionaries'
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
          <PostStayView info={info} locale={locale} token={token} />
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
          {info.room_number && info.show_room_pre_arrival ? (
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

function PostStayView({ info, locale, token }: { info: ReservationLinkInfo; locale: string; token: string }) {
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

      <FeedbackCard info={info} token={token} />

      {info.hotel_website || info.loyalty_discount_code ? (
        <Card>
          <CardBody className="space-y-2">
            <p className="flex items-center gap-2 text-sm font-semibold text-foreground"><Star size={15} className="text-accent" /> {t('reservationLink.comeBackTitle')}</p>
            <p className="text-sm text-muted">{t('reservationLink.comeBackBody')}</p>
            {info.loyalty_discount_code ? (
              <p className="flex items-center gap-2 rounded-md bg-surface-2 px-3 py-2 text-sm">
                <Tag size={14} className="shrink-0 text-accent" />
                {t('reservationLink.loyaltyCodeLabel')} <span className="font-mono font-bold text-foreground">{info.loyalty_discount_code}</span>
              </p>
            ) : null}
            {info.hotel_website ? (
              <a href={info.hotel_website} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-sm font-semibold text-accent hover:underline">
                <Globe size={14} /> {t('reservationLink.visitWebsite')}
              </a>
            ) : null}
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

// The 6 categories the hotel originally asked for, kept as the fallback
// when it hasn't configured its own list in Settings (step 8) --
// deliberately a guest-UI-defined key list rather than one DB column per
// category (see the step-6 migration's own comment): the hotel had already
// changed its mind about these twice in one session, so the next change is
// a frontend edit here, not another migration.
const DEFAULT_FEEDBACK_CATEGORIES = [
  { key: 'cleanliness', labelKey: 'reservationLink.categoryCleanliness' },
  { key: 'breakfast', labelKey: 'reservationLink.categoryBreakfast' },
  { key: 'reception', labelKey: 'reservationLink.categoryReception' },
  { key: 'services', labelKey: 'reservationLink.categoryServices' },
  { key: 'facilities', labelKey: 'reservationLink.categoryFacilities' },
  { key: 'bar', labelKey: 'reservationLink.categoryBar' },
] as const satisfies readonly { key: string; labelKey: TranslationKey }[]

// Step 8: the hotel's own category list (settings.feedbackCategories, set
// in PropertyModal) replaces the default when present. Its labels are
// whatever text the hotel typed there -- shown verbatim, not translated by
// locale, since the hotel only ever writes them in one language.
function feedbackCategoriesFor(info: ReservationLinkInfo, t: (key: TranslationKey) => string): { key: string; label: string }[] {
  if (info.feedback_categories && info.feedback_categories.length > 0) return info.feedback_categories
  return DEFAULT_FEEDBACK_CATEGORIES.map((category) => ({ key: category.key, label: t(category.labelKey) }))
}

// No OTA/social platform (Google, Booking.com, TripAdvisor) lets a business
// post a review on a guest's behalf -- they all require the guest to submit
// it there themselves. So the step-7 "integration" is just a labeled direct
// link per platform the hotel configured, all shown together at 5 stars;
// anything below 5 only ever reaches the internal fields below, never
// surfaced publicly.
const REVIEW_PLATFORMS = [
  { key: 'google', labelKey: 'reservationLink.feedbackReviewButtonGoogle' },
  { key: 'booking', labelKey: 'reservationLink.feedbackReviewButtonBooking' },
  { key: 'tripadvisor', labelKey: 'reservationLink.feedbackReviewButtonTripadvisor' },
] as const satisfies readonly { key: string; labelKey: TranslationKey }[]

function reviewUrlFor(info: ReservationLinkInfo, key: (typeof REVIEW_PLATFORMS)[number]['key']): string | null {
  if (key === 'google') return info.review_url_google
  if (key === 'booking') return info.review_url_booking
  return info.review_url_tripadvisor
}

// Picking the overall rating always moves to a details step (no more
// auto-submit-on-5): per-category stars are optional at any rating. The two
// open questions differ by rating instead of just reordering, per direct
// hotel feedback: a 5-star guest is asked what they'd want to find next time
// first, then an optional general comment (not "what would you improve" --
// that reads oddly after a perfect score); a <5 guest is asked what to
// improve first, then the next-stay question.
function FeedbackCard({ info, token }: { info: ReservationLinkInfo; token: string }) {
  const { t } = useLocale()
  type FeedbackState =
    | { phase: 'rate' }
    | { phase: 'details'; rating: number }
    | { phase: 'submitting'; rating: number }
    | { phase: 'done'; rating: number }
    | { phase: 'error'; rating: number }
  const [state, setState] = useState<FeedbackState>(
    info.feedback_rating ? { phase: 'done', rating: info.feedback_rating } : { phase: 'rate' },
  )
  const [categoryRatings, setCategoryRatings] = useState<Record<string, number>>({})
  const [improveSuggestion, setImproveSuggestion] = useState('')
  const [nextStayWish, setNextStayWish] = useState('')
  const [generalComment, setGeneralComment] = useState('')

  return (
    <Card>
      <CardBody className="space-y-3">
        <p className="text-sm font-semibold text-foreground">{t('reservationLink.feedbackTitle')}</p>
        {renderFeedbackBody()}
      </CardBody>
    </Card>
  )

  function renderFeedbackBody() {
    if (state.phase === 'done') {
      const reviewPlatforms = state.rating === 5
        ? REVIEW_PLATFORMS.map((platform) => ({ ...platform, url: reviewUrlFor(info, platform.key) })).filter((platform) => platform.url)
        : []
      return (
        <div className="space-y-2">
          <StarRow value={state.rating} onChange={() => {}} readOnly />
          <p className="text-sm text-muted">{t('reservationLink.feedbackThanks')}</p>
          {reviewPlatforms.length > 0 ? (
            <div className="flex flex-wrap gap-3">
              {reviewPlatforms.map((platform) => (
                <a key={platform.key} href={platform.url ?? undefined} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-sm font-semibold text-accent hover:underline">
                  <Star size={14} /> {t(platform.labelKey)}
                </a>
              ))}
            </div>
          ) : null}
        </div>
      )
    }
    if (state.phase === 'rate') {
      return <StarRow value={0} onChange={(rating) => setState({ phase: 'details', rating })} />
    }
    if (state.phase === 'details') {
      const improveField = (
        <FieldGroup key="improve">
          <Label htmlFor="feedback-comment">{t('reservationLink.feedbackCommentPlaceholder')}</Label>
          <Textarea id="feedback-comment" rows={2} value={improveSuggestion} onChange={(e) => setImproveSuggestion(e.target.value)} />
        </FieldGroup>
      )
      const nextStayField = (
        <FieldGroup key="nextStay">
          <Label htmlFor="feedback-next-stay">{t('reservationLink.feedbackNextStayQuestion')}</Label>
          <Textarea id="feedback-next-stay" rows={2} value={nextStayWish} onChange={(e) => setNextStayWish(e.target.value)} />
        </FieldGroup>
      )
      const generalCommentField = (
        <FieldGroup key="generalComment">
          <Label htmlFor="feedback-general-comment">{t('reservationLink.feedbackGeneralComment')}</Label>
          <Textarea id="feedback-general-comment" rows={2} value={generalComment} onChange={(e) => setGeneralComment(e.target.value)} />
        </FieldGroup>
      )
      return (
        <div className="space-y-3">
          <StarRow value={state.rating} onChange={() => {}} readOnly />
          {state.rating === 5 ? [nextStayField, generalCommentField] : [improveField, nextStayField]}
          <div className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted">{t('reservationLink.feedbackCategoriesTitle')}</p>
            <div className="space-y-1.5">
              {feedbackCategoriesFor(info, t).map((category) => (
                <div key={category.key} className="flex items-center justify-between gap-2">
                  <span className="text-sm text-foreground">{category.label}</span>
                  <StarRow
                    value={categoryRatings[category.key] ?? 0}
                    onChange={(rating) => setCategoryRatings((prev) => ({ ...prev, [category.key]: rating }))}
                    size={18}
                  />
                </div>
              ))}
            </div>
          </div>
          <Button onClick={() => { void doSubmit(state.rating) }}>{t('reservationLink.feedbackSubmit')}</Button>
        </div>
      )
    }
    if (state.phase === 'submitting') {
      return <p className="text-sm text-muted">{t('flow.loading')}</p>
    }
    // error
    return (
      <div className="space-y-2">
        <StarRow value={state.rating} onChange={() => {}} readOnly />
        <p className="text-sm text-bad-ink">{t('reservationLink.feedbackError')}</p>
        <Button variant="secondary" onClick={() => { void doSubmit(state.rating) }}>{t('reservationLink.retry')}</Button>
      </div>
    )
  }

  async function doSubmit(rating: number) {
    setState({ phase: 'submitting', rating })
    const ok = await submitReservationFeedback(
      token,
      rating,
      categoryRatings,
      rating === 5 ? null : (improveSuggestion.trim() || null),
      nextStayWish.trim() || null,
      rating === 5 ? (generalComment.trim() || null) : null,
    ).catch(() => false)
    if (ok) {
      setState({ phase: 'done', rating })
    } else {
      setState({ phase: 'error', rating })
    }
  }
}

function StarRow({ value, onChange, readOnly, size = 26 }: { value: number; onChange: (rating: number) => void; readOnly?: boolean; size?: number }) {
  return (
    <div className="flex gap-1">
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          type="button"
          disabled={readOnly}
          onClick={() => onChange(n)}
          aria-label={`${n} / 5`}
          className={readOnly ? 'cursor-default' : 'cursor-pointer'}
        >
          <Star size={size} className={n <= value ? 'fill-current text-accent' : 'text-line-strong'} />
        </button>
      ))}
    </div>
  )
}
