import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { dropdownTransitionClassName, useDropdownTransition } from '@homisuite/ui'
import { MessageSquare } from 'lucide-react'
import { supabase } from '../core/client'
import { useModuleRuntime } from '../core/ModuleRuntimeContext'
import {
  getHousekeepingMessagesLastReadAt,
  listHousekeepingMessages,
  markHousekeepingMessagesRead,
  subscribeToHousekeepingMessages,
} from '../modules/housekeeping-ops/api'
import type { HousekeepingMessage } from '../modules/housekeeping-ops/types'

function timeAgo(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime()
  const minutes = Math.round(diffMs / 60000)
  if (minutes < 1) return 'ora'
  if (minutes < 60) return `${minutes} min fa`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours} h fa`
  return new Date(iso).toLocaleDateString('it-IT', { day: '2-digit', month: '2-digit' })
}

// Reuses the exact same source (housekeeping_messages) as apps/staff's
// "Camera pronta"/"frasi pronte" -- this is the "equivalenza fra viste"
// piece for app.homisuite: reception never has a staff.homisuite account,
// so this global bell (reachable from any page, not just the Housekeeping
// module) plus the native push notify-housekeeping-message already sends
// are the only way those messages actually reach them. The full,
// composable history lives in the Housekeeping module's own Messaggi tab;
// this stays a lightweight "what did I miss" dropdown.
export function HousekeepingMessagesBell() {
  const runtime = useModuleRuntime()
  const propertyId = runtime.property?.id ?? null
  const profileId = runtime.session?.user.id ?? null
  const entitled = runtime.entitlements.some((item) => item.enabled && item.slug === 'housekeeping')

  const [open, setOpen] = useState(false)
  const { state, mounted } = useDropdownTransition(open)
  const rootRef = useRef<HTMLDivElement>(null)
  const [messages, setMessages] = useState<HousekeepingMessage[]>([])
  const [lastReadAt, setLastReadAt] = useState<string | null>(null)

  useEffect(() => {
    if (!entitled || !propertyId || !profileId) return
    let cancelled = false
    void listHousekeepingMessages(supabase, propertyId, 20).then((rows) => { if (!cancelled) setMessages(rows) })
    // No reads row yet (first time this account sees the feature) -- treat
    // "now" as already caught up instead of flooding a brand-new badge with
    // every message ever sent at this property.
    void getHousekeepingMessagesLastReadAt(supabase, propertyId, profileId).then((value) => {
      if (cancelled) return
      if (value) { setLastReadAt(value); return }
      const now = new Date().toISOString()
      setLastReadAt(now)
      void markHousekeepingMessagesRead(supabase, propertyId, profileId)
    })
    return () => { cancelled = true }
  }, [entitled, propertyId, profileId])

  useEffect(() => {
    if (!entitled || !propertyId) return
    return subscribeToHousekeepingMessages(supabase, propertyId, (message) => {
      setMessages((prev) => [message, ...prev].slice(0, 20))
    })
  }, [entitled, propertyId])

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

  if (!entitled || !propertyId || !profileId) return null

  const unreadCount = lastReadAt ? messages.filter((m) => m.sender_profile_id !== profileId && m.created_at > lastReadAt).length : 0

  function onToggle() {
    const next = !open
    setOpen(next)
    if (next && propertyId && profileId) {
      const now = new Date().toISOString()
      setLastReadAt(now)
      void markHousekeepingMessagesRead(supabase, propertyId, profileId)
    }
  }

  return (
    <div className="account-menu" ref={rootRef}>
      <button
        className="account-trigger"
        type="button"
        aria-label={unreadCount > 0 ? `Messaggi, ${unreadCount} da leggere` : 'Messaggi'}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={onToggle}
        style={{ position: 'relative' }}
      >
        <MessageSquare size={17} />
        {unreadCount > 0 ? (
          <span
            style={{
              position: 'absolute', top: 2, right: 2, minWidth: 15, height: 15, padding: '0 3px',
              borderRadius: 999, background: 'var(--danger, #d0362f)', color: '#fff', fontSize: 10, fontWeight: 700,
              display: 'flex', alignItems: 'center', justifyContent: 'center', lineHeight: 1,
            }}
          >
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        ) : null}
      </button>
      {mounted && (
        <div className={dropdownTransitionClassName(state, 'account-popover')} data-origin="bottom-right" role="menu">
          <div className="account-popover-head">
            <strong>Messaggi</strong>
            <small>Pulizie &middot; Reception &middot; Manutenzione</small>
          </div>
          {messages.length === 0 ? (
            <p style={{ padding: '12px 16px', fontSize: 13, color: 'var(--muted)' }}>Nessun messaggio.</p>
          ) : (
            <div style={{ maxHeight: 320, overflowY: 'auto' }}>
              {messages.slice(0, 8).map((message) => (
                <div key={message.id} className="account-menu-row" style={{ cursor: 'default', alignItems: 'flex-start', flexDirection: 'column', gap: 2 }}>
                  <div style={{ display: 'flex', gap: 6, fontSize: 11.5, color: 'var(--muted)', width: '100%' }}>
                    <strong style={{ color: 'var(--ink)' }}>{message.sender_name}</strong>
                    {message.room_number ? <span>&middot; Camera {message.room_number}</span> : null}
                    <span style={{ marginLeft: 'auto' }}>{timeAgo(message.created_at)}</span>
                  </div>
                  <span style={{ fontSize: 13 }}>{message.body}</span>
                </div>
              ))}
            </div>
          )}
          <Link className="account-menu-row" to="/housekeeping-ops" onClick={() => setOpen(false)}>
            <MessageSquare size={16} /><span>Vedi tutti i messaggi</span>
          </Link>
        </div>
      )}
    </div>
  )
}
