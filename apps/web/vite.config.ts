import { randomUUID } from 'node:crypto'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { sentryVitePlugin } from '@sentry/vite-plugin'

// One id per `vite build` invocation (and per `vite dev` process) -- not
// derived from any single file's content, so a deploy that only changes a
// lazily-imported chunk (never referenced from index.html, so the old
// entry-script-hash-diffing approach missed it entirely) still changes
// this id. Prefers Vercel's own commit SHA when building there, so the id
// is also meaningful to a human comparing two deploys; falls back to a
// random one for local dev/other hosts.
const buildId = process.env.VERCEL_GIT_COMMIT_SHA ?? randomUUID()

// Serves the same buildId at a stable, never-hashed path in both dev and
// prod -- useAppUpdate.ts polls this and compares it against the value
// baked into its own bundle (see the `define` below) to notice a new
// deploy. vercel.json forces Cache-Control: no-store on this path too, so
// an edge/CDN cache layer can't keep serving a stale copy regardless of
// what fetch()'s own `cache: 'no-store'` option does (that option only
// controls the browser's local cache, never an upstream one).
function buildVersionEndpoint(): Plugin {
  const body = JSON.stringify({ buildId })
  return {
    name: 'build-version-endpoint',
    configureServer(server) {
      server.middlewares.use('/build-version.json', (_req, res) => {
        res.setHeader('content-type', 'application/json')
        res.setHeader('cache-control', 'no-store')
        res.end(body)
      })
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'build-version.json', source: body })
    },
  }
}

export default defineConfig({
  plugins: [
    react(),
    buildVersionEndpoint(),
    // Uploads readable stack traces for minified production code, then
    // deletes the maps so they're never served from the public dist/
    // folder. No-ops (via `disable`) when SENTRY_AUTH_TOKEN isn't set, e.g.
    // local builds and CI runs that don't carry the secret -- must stay
    // last in this list, same as Sentry's own setup docs require.
    sentryVitePlugin({
      org: 'homisuite',
      project: 'homisuite-web',
      authToken: process.env.SENTRY_AUTH_TOKEN,
      disable: !process.env.SENTRY_AUTH_TOKEN,
      release: { name: buildId },
      sourcemaps: { filesToDeleteAfterUpload: ['dist/**/*.js.map'] },
    }),
  ],
  build: {
    sourcemap: 'hidden',
  },
  define: {
    'import.meta.env.VITE_BUILD_ID': JSON.stringify(buildId),
  },
})
