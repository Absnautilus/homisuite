import { useEffect, useState, type ComponentPropsWithoutRef, type ReactNode } from 'react'
import { Maximize2, Minimize2 } from 'lucide-react'

interface FullscreenableCardProps extends Omit<ComponentPropsWithoutRef<'section'>, 'className'> {
  children: ReactNode
  className?: string
  // Named for the aria-label only ("Espandi Ordini a schermo intero") --
  // the card's own heading stays wherever it already is in `children`.
  label: string
}

// Drop-in replacement for <section className="shell-card">: same card,
// plus a desktop-only expand/collapse icon (hidden on narrow viewports via
// .shell-card-fullscreen-toggle's own media query -- a touch screen has no
// use for "more room", it's already full-width). Not a true fullscreen:
// the sidebar stays visible and reachable -- this only gives a dense
// table/grid room to show itself whole without its own scrollbar, bounded
// to the content area (see .shell-card-fullscreen's own comment).
export function FullscreenableCard({ children, className, label, ...rest }: FullscreenableCardProps) {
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

  return (
    <section {...rest} className={`shell-card${fullscreen ? ' shell-card-fullscreen' : ''}${className ? ` ${className}` : ''}`}>
      <button
        type="button"
        className="shell-card-fullscreen-toggle"
        title={fullscreen ? 'Riduci' : 'Schermo intero'}
        aria-label={fullscreen ? `Riduci ${label}` : `Espandi ${label} a schermo intero`}
        onClick={() => setFullscreen((value) => !value)}
      >
        {fullscreen ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
      </button>
      {children}
    </section>
  )
}
