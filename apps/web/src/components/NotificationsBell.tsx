import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { dropdownTransitionClassName, useDropdownTransition } from '@homisuite/ui'
import { Bell, Boxes } from 'lucide-react'
import { useModuleRuntime } from '../core/ModuleRuntimeContext'
import { supabase } from '../core/client'
import { listInventoryItems, subscribeToInventoryItems } from '../modules/housekeeping-ops/api'
import type { InventoryItem } from '../modules/housekeeping-ops/types'

// First real source for this notification center: low-stock magazzino
// items, for whoever can actually act on them (housekeeping.manage --
// same gate Ordini e fornitori's own "Sotto scorta" count uses). Other
// candidates noted in the original placeholder (escalated maintenance
// tickets, etc.) can join this list the same way later.
function useLowStockAlerts(): InventoryItem[] {
  const runtime = useModuleRuntime()
  const propertyId = runtime.property?.id ?? null
  const entitled = runtime.entitlements.some((item) => item.enabled && item.slug === 'housekeeping')
  const [items, setItems] = useState<InventoryItem[]>([])

  useEffect(() => {
    setItems([])
    if (!propertyId || !entitled) return
    let cancelled = false
    async function load() {
      const allowed = await runtime.hasPermission('housekeeping.manage')
      if (cancelled || !allowed) return
      const all = await listInventoryItems(supabase, propertyId as string)
      if (!cancelled) setItems(all.filter((item) => item.stock_quantity <= item.reorder_threshold))
    }
    void load()
    return subscribeToInventoryItems(supabase, propertyId, () => void load())
  }, [propertyId, entitled, runtime])

  return items
}

export function NotificationsBell() {
  const [open, setOpen] = useState(false)
  const { state, mounted } = useDropdownTransition(open)
  const rootRef = useRef<HTMLDivElement>(null)
  const lowStock = useLowStockAlerts()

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
        className="account-trigger notifications-trigger"
        type="button"
        aria-label={lowStock.length > 0 ? `Notifiche, ${lowStock.length} da vedere` : 'Notifiche'}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <Bell size={17} />
        {lowStock.length > 0 ? <span className="notifications-dot">{lowStock.length}</span> : null}
      </button>
      {mounted && (
        <div className={dropdownTransitionClassName(state, 'account-popover')} data-origin="bottom-right" role="menu">
          <div className="account-popover-head">
            <strong>Notifiche</strong>
          </div>
          {lowStock.length === 0 ? (
            <p style={{ padding: '12px 16px', fontSize: 13, color: 'var(--muted)' }}>Nessuna notifica per ora.</p>
          ) : (
            <div className="notifications-list">
              <p className="notifications-list-head">Sotto scorta in magazzino</p>
              {lowStock.map((item) => (
                <Link
                  key={item.id}
                  to="/housekeeping-ops?tab=fornitori&sub=scorte"
                  className="notifications-item"
                  role="menuitem"
                  onClick={() => setOpen(false)}
                >
                  <span className="notifications-item-icon"><Boxes size={14} /></span>
                  <span className="notifications-item-text">
                    <span className="notifications-item-name">{item.name}</span>
                    <span className="notifications-item-detail">{item.stock_quantity} in scorta · soglia {item.reorder_threshold}</span>
                  </span>
                </Link>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
