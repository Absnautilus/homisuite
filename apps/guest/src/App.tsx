import { GuestApp } from '@/guest/guest-app'
import { TransferTrackingPage } from '@/guest/transfer-tracking'
import { LocaleProvider } from '@/lib/i18n/locale-context'
import { UiScaleProvider } from '@/lib/ui-scale-context'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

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

// The original Housekeeping repo mounted this under /g/* alongside a
// sibling /staff/* app in the same deployment; apps/guest is now its own
// single-purpose deployment, one shared domain for every hotel (the hotel
// id travels in the URL, see src/lib/env.ts), so it owns the whole origin
// directly instead of a path prefix.
export function App() {
  const transferId = matchTransferTrackingPath()

  return (
    <LocaleProvider>
      <UiScaleProvider>
        {transferId ? <TransferTrackingPage transferId={transferId} /> : <GuestApp />}
      </UiScaleProvider>
    </LocaleProvider>
  )
}
