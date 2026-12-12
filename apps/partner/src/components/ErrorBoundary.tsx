import { Component, type ReactNode } from 'react'
import * as Sentry from '@sentry/react'
import { Button } from '@homisuite/ui'

const CHUNK_RELOAD_KEY = 'partner_chunk_reload_at'
const CHUNK_RELOAD_COOLDOWN_MS = 60_000

// Same risk as apps/web (see its own ErrorBoundary): a tab left open across
// a deploy holds stale chunk hashes, and the next navigation to a route it
// hasn't loaded yet in this session fails to fetch it. Without this
// boundary React unmounts the whole tree -- a blank page with nothing to
// click, and partners have no one on hand to tell them to reload.
function isChunkLoadError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error)
  return /dynamically imported module|loading chunk|chunkloaderror/i.test(message)
}

export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  override state: { error: Error | null } = { error: null }

  static getDerivedStateFromError(error: Error) {
    return { error }
  }

  override componentDidCatch(error: Error, info: { componentStack: string }) {
    if (!isChunkLoadError(error)) {
      console.error(error)
      Sentry.captureException(error, { contexts: { react: { componentStack: info.componentStack } } })
      return
    }
    let lastReload = 0
    try {
      lastReload = Number(sessionStorage.getItem(CHUNK_RELOAD_KEY) ?? 0)
    } catch {
      return
    }
    if (Date.now() - lastReload < CHUNK_RELOAD_COOLDOWN_MS) return
    try {
      sessionStorage.setItem(CHUNK_RELOAD_KEY, String(Date.now()))
    } catch {
      return
    }
    window.location.reload()
  }

  override render() {
    if (this.state.error) {
      const chunkLoad = isChunkLoadError(this.state.error)
      return (
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 16, minHeight: '100vh', padding: 24, textAlign: 'center' }}>
          <strong>{chunkLoad ? 'Aggiornamento in corso…' : 'Qualcosa non ha funzionato.'}</strong>
          {!chunkLoad ? (
            <>
              <p className="muted">Prova a ricaricare la pagina. Se il problema continua, contatta la struttura.</p>
              <Button variant="primary" onClick={() => window.location.reload()}>Ricarica pagina</Button>
            </>
          ) : null}
        </div>
      )
    }
    return this.props.children
  }
}
