import * as Sentry from '@sentry/react'

// Imported as the very first line of main.tsx, before any other module --
// Sentry's own instrumentation (global error/unhandledrejection listeners,
// fetch/XHR tracing) has to be in place before anything else can throw.
// VITE_SENTRY_DSN unset (no value in .env.local, or not configured in
// Vercel yet) makes Sentry.init() a documented no-op: nothing is sent, the
// app behaves exactly as it did before this file existed.
Sentry.init({
  dsn: import.meta.env.VITE_SENTRY_DSN,
  environment: import.meta.env.MODE,
  release: import.meta.env.VITE_BUILD_ID,
  integrations: [Sentry.browserTracingIntegration()],
  // 100% locally so a manual check always shows a trace; real traffic
  // samples down once this ships.
  tracesSampleRate: import.meta.env.DEV ? 1.0 : 0.1,
})
