import { GuestApp } from '@/guest/guest-app'
import { TransferTrackingPage } from '@/guest/transfer-tracking'
import { PreArrivalTrackingPage, type PreArrivalTrackingModule } from '@/guest/pre-arrival-tracking'
import { ReservationLinkScreen } from '@/guest/reservation-link-screen'
import { LocaleProvider } from '@/lib/i18n/locale-context'
import { UiScaleProvider } from '@/lib/ui-scale-context'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
// create_reservation_guest_link mints a 32-byte token, hex-encoded -> 64
// hex chars (see the step 4 migration header for why this isn't a UUID:
// more entropy than a v4 UUID, matching guest_login's own token shape --
// this capability is longer-lived and broader than a transfer-tracking id).
const RESERVATION_LINK_TOKEN_RE = /^[0-9a-f]{64}$/i
const PRE_ARRIVAL_TRACKING_MODULES: readonly PreArrivalTrackingModule[] = ['transfers', 'dining', 'experiences', 'specials']

// /trasferimento/<transfers.id> is the one path on this domain that isn't
// a per-hotel guest_slug (see env.ts' own getHotelSlugFromPath, which only
// ever reads the FIRST path segment -- "trasferimento" never collides with
// a real hotel slug since slugify_hotel_name never produces that exact
// word on its own, and even if it somehow did, this check only fires when
// the second segment is also a valid uuid). No login, no hotel resolution:
// get_transfer_tracking (security definer, anon-grantable) is this page's
// entire access path, exactly like create_transfer_request's own public,
// stay-token-free guest intake (see the transfers step 1 migration header).
function matchTransferTrackingPath(): string | null {
  const segments = window.location.pathname.split('/').filter(Boolean)
  if (segments[0] === 'trasferimento' && segments[1] && UUID_RE.test(segments[1])) {
    return segments[1]
  }
  return null
}

// /pre-arrivo/<dining|experiences|specials>/<id> -- the same idiom as
// /trasferimento/<id> above, for the three modules that got their own
// prestay tracking RPC instead of reusing Transfer's (see
// pre-arrival-tracking.tsx and guest-api.ts's own prestay section).
function matchPreArrivalTrackingPath(): { module: PreArrivalTrackingModule; id: string } | null {
  const segments = window.location.pathname.split('/').filter(Boolean)
  const module = segments[0] === 'pre-arrivo' ? segments[1] : null
  if (module && (PRE_ARRIVAL_TRACKING_MODULES as readonly string[]).includes(module) && segments[2] && UUID_RE.test(segments[2])) {
    return { module: module as PreArrivalTrackingModule, id: segments[2] }
  }
  return null
}

// /prenotazione/<token> -- docs/guest-lifecycle.md step 4's one personal
// link, same no-slug-needed idiom as /trasferimento and /pre-arrivo above:
// resolve_reservation_link (reservation-link-screen.tsx) is this path's
// entire access check.
function matchReservationLinkPath(): string | null {
  const segments = window.location.pathname.split('/').filter(Boolean)
  if (segments[0] === 'prenotazione' && segments[1] && RESERVATION_LINK_TOKEN_RE.test(segments[1])) {
    return segments[1]
  }
  return null
}

// The original Housekeeping repo mounted this under /g/* alongside a
// sibling /staff/* app in the same deployment; apps/guest is now its own
// single-purpose deployment, one shared domain for every hotel (the hotel
// id travels in the URL, see src/lib/env.ts), so it owns the whole origin
// directly instead of a path prefix.
export function App() {
  const transferId = matchTransferTrackingPath()
  const preArrivalTracking = matchPreArrivalTrackingPath()
  const reservationLinkToken = matchReservationLinkPath()

  return (
    <LocaleProvider>
      <UiScaleProvider>
        {transferId ? (
          <TransferTrackingPage transferId={transferId} />
        ) : preArrivalTracking ? (
          <PreArrivalTrackingPage module={preArrivalTracking.module} id={preArrivalTracking.id} />
        ) : reservationLinkToken ? (
          <ReservationLinkScreen token={reservationLinkToken} />
        ) : (
          <GuestApp />
        )}
      </UiScaleProvider>
    </LocaleProvider>
  )
}
