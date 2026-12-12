import * as Sentry from '@sentry/react'

// Imported as the very first line of main.tsx, before any other module --
// see apps/web/src/instrument.ts's own header for why. VITE_SENTRY_DSN
// unset makes Sentry.init() a documented no-op.
Sentry.init({
  dsn: import.meta.env.VITE_SENTRY_DSN,
  environment: import.meta.env.MODE,
  release: import.meta.env.VITE_BUILD_ID,
  integrations: [Sentry.browserTracingIntegration()],
  tracesSampleRate: import.meta.env.DEV ? 1.0 : 0.1,
})
