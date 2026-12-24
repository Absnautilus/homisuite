import { useLayoutEffect, useEffect, useRef, useState, type ComponentPropsWithoutRef, type ReactNode } from 'react'
import { Maximize2, Minimize2 } from 'lucide-react'

interface FullscreenableCardProps extends Omit<ComponentPropsWithoutRef<'section'>, 'className'> {
  children: ReactNode
  className?: string
  // Named for the aria-label only ("Espandi Ordini a schermo intero") --
  // the card's own heading stays wherever it already is in `children`.
  label: string
}

function storageKey(label: string) {
  return `shell-card-fullscreen:${window.location.pathname}:${label}`
}

// Drop-in replacement for <section className="shell-card">: same card,
// plus a desktop-only expand/collapse icon (hidden on narrow viewports via
// .shell-card-fullscreen-toggle's own media query -- a touch screen has no
// use for "more room", it's already full-width). Not a true fullscreen:
// the sidebar stays visible and reachable -- this only gives a dense
// table/grid room to show itself whole without its own scrollbar, bounded
// to the content area (see .shell-card-fullscreen's own comment).
export function FullscreenableCard({ children, className, label, style, ...rest }: FullscreenableCardProps) {
  const [fullscreen, setFullscreen] = useState(false)
  // Where the card already sits (viewport-relative) the moment it expands --
  // whatever a page renders above it (a ModuleNav bar, a page title) stays
  // exactly where it is instead of being covered: the card grows downward
  // from its own current top, never upward over page content. Captured
  // while the card is still in normal flow, not in an effect that runs
  // after the fixed positioning already applied.
  const sectionRef = useRef<HTMLElement>(null)
  const [fullscreenTop, setFullscreenTop] = useState(16)

  // Several pages swap this card's own tab via a `hidden` attribute (no
  // remount) but others swap it via an actual route or conditional render
  // (a real remount, which would otherwise reset the plain useState above).
  // Restoring from sessionStorage here, before paint, re-expands the card
  // on remount with no visible flash: the card still mounts in normal flow
  // for this one layout pass, so its real pre-fullscreen position is there
  // to capture, same as a fresh click would do.
  useLayoutEffect(() => {
    if (sessionStorage.getItem(storageKey(label)) !== '1' || !sectionRef.current) return
    setFullscreenTop(Math.max(16, sectionRef.current.getBoundingClientRect().top))
    setFullscreen(true)
    // Only on mount -- `label` identifies this card for its whole lifetime.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (!fullscreen) return
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape') setFullscreenState(false) }
    document.addEventListener('keydown', onKeyDown)
    document.body.classList.add('shell-card-fullscreen-open')
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      document.body.classList.remove('shell-card-fullscreen-open')
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fullscreen])

  function setFullscreenState(next: boolean) {
    if (next && sectionRef.current) {
      setFullscreenTop(Math.max(16, sectionRef.current.getBoundingClientRect().top))
    }
    setFullscreen(next)
    sessionStorage.setItem(storageKey(label), next ? '1' : '0')
  }

  function toggleFullscreen() {
    setFullscreenState(!fullscreen)
  }

  return (
    <section
      {...rest}
      ref={sectionRef}
      className={`shell-card${fullscreen ? ' shell-card-fullscreen' : ''}${className ? ` ${className}` : ''}`}
      style={fullscreen ? { ...style, top: fullscreenTop } : style}
    >
      <button
        type="button"
        className="shell-card-fullscreen-toggle"
        title={fullscreen ? 'Riduci' : 'Schermo intero'}
        aria-label={fullscreen ? `Riduci ${label}` : `Espandi ${label} a schermo intero`}
        onClick={toggleFullscreen}
      >
        {fullscreen ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
      </button>
      <div className={fullscreen ? 'shell-card-fullscreen-body' : undefined}>
        {children}
      </div>
    </section>
  )
}
