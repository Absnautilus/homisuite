import { useCallback, useEffect, useRef, useState } from 'react'

const CHECK_INTERVAL_MS = 5 * 60_000

// A device left open overnight (a reception tablet, mostly) can silently
// reload itself once an update is found -- nobody's realistically mid-task
// at this hour, so there's no banner to dismiss and no "Aggiorna ora" to
// click. Outside this window the dismissible banner still applies, since
// someone could genuinely be using the device right then. Local device
// time, deliberately not hotel-timezone-aware -- good enough for "nobody's
// working right now" without needing a timezone source per hotel. Minutes
// since midnight, not just the hour, so the window can end on a half hour.
const QUIET_HOURS_START_MIN = 4 * 60
const QUIET_HOURS_END_MIN = 4 * 60 + 30

function inQuietHours(): boolean {
  const now = new Date()
  const minutesSinceMidnight = now.getHours() * 60 + now.getMinutes()
  return minutesSinceMidnight >= QUIET_HOURS_START_MIN && minutesSinceMidnight < QUIET_HOURS_END_MIN
}

// Baked in once at build time (see vite.config.ts's `define`) -- a fresh id
// per `vite build` invocation, not derived from any single file's content,
// so it changes on every real deploy even one that only touches a
// lazily-imported chunk no HTML ever references.
const CURRENT_BUILD_ID = import.meta.env.VITE_BUILD_ID as string | undefined

interface BuildVersionResponse {
  buildId?: string
}

// Detects a new deploy while this tab stays open. The installed PWA on a
// hotel's shared tablet is practically never closed, so without this a
// device can keep running a stale build indefinitely after a fix ships --
// the same "stuck on an old version" problem the Housekeeping service
// worker's skipWaiting/clients.claim solves for itself (see
// public/sw.js), just for the app bundle rather than the worker file, and
// there's no fetch-intercepting service worker here to hook into instead.
export function useAppUpdate(): {
  available: boolean
  checking: boolean
  // null until the first manual check resolves; true/false afterward, so the
  // UI can say "nessun aggiornamento" instead of staying silent -- a person
  // pressing a button wants to know the check actually ran, not just trust
  // a background poll they can't see.
  lastManualCheckFoundNone: boolean | null
  reload: () => void
  checkNow: () => void
} {
  const [available, setAvailable] = useState(false)
  const [checking, setChecking] = useState(false)
  const [lastManualCheckFoundNone, setLastManualCheckFoundNone] = useState<boolean | null>(null)
  // Only the explicit button press should report "nessun aggiornamento" --
  // the silent background polls (mount/interval/focus) run the same check
  // and must not overwrite that feedback behind the person's back.
  const manualRef = useRef(false)

  const check = useCallback(async () => {
    if (!CURRENT_BUILD_ID) return
    const manual = manualRef.current
    manualRef.current = false
    if (manual) setChecking(true)
    try {
      const res = await fetch('/build-version.json', { cache: 'no-store' })
      if (!res.ok) return
      const data = (await res.json()) as BuildVersionResponse
      if (data.buildId && data.buildId !== CURRENT_BUILD_ID) {
        if (inQuietHours()) {
          window.location.reload()
          return
        }
        setAvailable(true)
        if (manual) setLastManualCheckFoundNone(false)
      } else if (manual) {
        setLastManualCheckFoundNone(true)
      }
    } catch {
      // Offline or a transient network blip -- just try again next tick.
    } finally {
      if (manual) setChecking(false)
    }
  }, [])

  useEffect(() => {
    // visibilitychange/focus only fire on a *change* -- the app is already
    // visible and focused the instant it mounts, so neither one ever fires
    // during a session that's opened once and never backgrounded. A PWA
    // used in short bursts (open, check a request, close) could otherwise
    // go through every session without running a single check, leaving it
    // stuck on a stale build indefinitely with the banner never appearing.
    void check()
    const interval = setInterval(() => void check(), CHECK_INTERVAL_MS)
    function onVisible() {
      if (document.visibilityState === 'visible') void check()
    }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('focus', onVisible)
    return () => {
      clearInterval(interval)
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('focus', onVisible)
    }
  }, [check])

  return {
    available,
    checking,
    lastManualCheckFoundNone,
    reload: () => window.location.reload(),
    checkNow: () => {
      manualRef.current = true
      void check()
    },
  }
}
