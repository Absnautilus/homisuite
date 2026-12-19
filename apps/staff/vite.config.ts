import { randomUUID } from 'node:crypto'
import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { sentryVitePlugin } from '@sentry/vite-plugin'

// One id per `vite build` invocation -- used as Sentry's `release` so
// issues link back to the exact deploy that introduced them (see
// apps/guest/vite.config.ts's own copy of this comment).
const buildId = process.env.VERCEL_GIT_COMMIT_SHA ?? randomUUID()

export default defineConfig({
  plugins: [
    react(),
    sentryVitePlugin({
      org: 'homisuite',
      project: 'homisuite-staff',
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
