import { useEffect, useRef, useState } from 'react'
import { dropdownTransitionClassName, useDropdownTransition } from '@homisuite/ui'
import { Bell } from 'lucide-react'

// Placeholder notification center: no real source feeds it yet (unlike
// HousekeepingMessagesBell, which Messaggi's own nav entry has made
// redundant as a header icon -- this replaces it). Future candidates:
// low-stock alerts, escalated maintenance tickets, anything else that
// currently has no cross-module "something needs attention" surface.
export function NotificationsBell() {
  const [open, setOpen] = useState(false)
  const { state, mounted } = useDropdownTransition(open)
  const rootRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    function onPointerDown(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false)
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [])

  return (
    <div className="account-menu" ref={rootRef}>
      <button
        className="account-trigger"
        type="button"
        aria-label="Notifiche"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <Bell size={17} />
      </button>
      {mounted && (
        <div className={dropdownTransitionClassName(state, 'account-popover')} data-origin="bottom-right" role="menu">
          <div className="account-popover-head">
            <strong>Notifiche</strong>
          </div>
          <p style={{ padding: '12px 16px', fontSize: 13, color: 'var(--muted)' }}>Nessuna notifica per ora.</p>
        </div>
      )}
    </div>
  )
}
