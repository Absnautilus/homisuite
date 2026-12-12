import { randomUUID } from 'node:crypto'
import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { sentryVitePlugin } from '@sentry/vite-plugin'

// One id per `vite build` invocation -- used as Sentry's `release` so
// issues link back to the exact deploy that introduced them (see
// apps/web/vite.config.ts's own copy of this, which also serves its
// useAppUpdate.ts update-banner; this app has no such banner, so it skips
// that plugin and only needs the bare id).
const buildId = process.env.VERCEL_GIT_COMMIT_SHA ?? randomUUID()

export default defineConfig({
  plugins: [
    react(),
    // Uploads readable stack traces for minified production code, then
    // deletes the maps so they're never served from the public dist/
    // folder. No-ops (via `disable`) when SENTRY_AUTH_TOKEN isn't set, e.g.
    // local builds and CI runs that don't carry the secret -- must stay
    // last in this list, same as Sentry's own setup docs require.
    sentryVitePlugin({
      org: 'homisuite',
      project: 'homisuite-guest',
      authToken: process.env.SENTRY_AUTH_TOKEN,
      disable: !process.env.SENTRY_AUTH_TOKEN,
      release: { name: buildId },
      sourcemaps: { filesToDeleteAfterUpload: ['dist/**/*.js.map'] },
    }),
  ],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  build: {
    sourcemap: 'hidden',
  },
  define: {
    'import.meta.env.VITE_BUILD_ID': JSON.stringify(buildId),
  },
})
