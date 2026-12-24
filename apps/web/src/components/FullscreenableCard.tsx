import { useEffect, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Maximize2, Minimize2 } from 'lucide-react'

interface FullscreenableCardProps {
  children: ReactNode
  className?: string
  // Named for the aria-label only ("Espandi Ordini a schermo intero") --
  // the card's own heading stays wherever it already is in `children`.
  label: string
}

// Drop-in replacement for <section className="shell-card">: same card,
// plus a desktop-only expand/collapse icon (hidden on narrow viewports via
// .shell-card-fullscreen-toggle's own media query -- a touch screen has no
// use for "more room", it's already full-width). Fullscreen is positioning,
// not a route or a portal: the card stays exactly where it is in the tree,
// just promoted to position:fixed so it visually covers the sidebar too.
export function FullscreenableCard({ children, className, label }: FullscreenableCardProps) {
  const [fullscreen, setFullscreen] = useState(false)

  useEffect(() => {
    if (!fullscreen) return
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape') setFullscreen(false) }
    document.addEventListener('keydown', onKeyDown)
    document.body.classList.add('shell-card-fullscreen-open')
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      document.body.classList.remove('shell-card-fullscreen-open')
    }
  }, [fullscreen])

  const toggle = (
    <button
      type="button"
      className="shell-card-fullscreen-toggle"
      title={fullscreen ? 'Riduci' : 'Schermo intero'}
      aria-label={fullscreen ? `Riduci ${label}` : `Espandi ${label} a schermo intero`}
      onClick={() => setFullscreen((value) => !value)}
    >
      {fullscreen ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
    </button>
  )

  const card = (
    <section className={`shell-card${fullscreen ? ' shell-card-fullscreen' : ''}${className ? ` ${className}` : ''}`}>
      {toggle}
      {children}
    </section>
  )

  // Portaled to <body> while open, same reason Modal does it (see its own
  // comment): .shell-content sits inside .app-shell's isolated stacking
  // context, so no z-index on a descendant can ever paint above .sidebar
  // (z-index 30, a *sibling* of .shell-content in that same context) --
  // only escaping the context entirely does.
  return fullscreen ? createPortal(card, document.body) : card
}
