import { randomUUID } from 'node:crypto'
import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// One id per `vite build` invocation -- used as Sentry's `release` so
// issues link back to the exact deploy that introduced them (see
// apps/web/vite.config.ts's own copy of this, which also serves its
// useAppUpdate.ts update-banner; this app has no such banner, so it skips
// that plugin and only needs the bare id).
const buildId = process.env.VERCEL_GIT_COMMIT_SHA ?? randomUUID()

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  define: {
    'import.meta.env.VITE_BUILD_ID': JSON.stringify(buildId),
  },
})
