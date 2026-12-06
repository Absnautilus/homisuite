import { useEffect, useState } from 'react'
import { Card, CardBody } from '@/components/ui/card'
import { StatusBadge } from '@/components/ui/badge'
import { cancelSpecialOrder, fetchSpecialsCatalog, isInvalidSessionError, listMySpecialOrders } from '@/lib/guest-api'
import { useLocale } from '@/lib/i18n/locale-context'
import type { Special, SpecialOrder } from '@/lib/types'

const POLL_INTERVAL_MS = 12_000

// Mirrors cancel_special_order's own WHERE clause -- not already
// completed/cancelled. Unlike Experiences' own isCancellable, there's no
// date bound to check: a special order has no reservation_date at all.
function isCancellable(order: SpecialOrder): boolean {
  return order.status !== 'completed' && order.status !== 'cancelled'
}

export function SpecialsMyOrders({ token, onSessionExpired }: { token: string; onSessionExpired: () => void }) {
  const { t } = useLocale()
  const [orders, setOrders] = useState<SpecialOrder[] | null>(null)
  const [specials, setSpecials] = useState<Special[]>([])
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    fetchSpecialsCatalog()
      .then(({ specials }) => setSpecials(specials))
      .catch(() => {
        // the cards still work without a resolved item name, just less useful
      })
  }, [])

  useEffect(() => {
    let cancelled = false

    async function load() {
      try {
        const data = await listMySpecialOrders(token)
        if (!cancelled) setOrders(data)
      } catch (cause) {
        if (isInvalidSessionError(cause)) {
          onSessionExpired()
          return
        }
        if (!cancelled) setError(t('specials.loadOrdersError'))
      }
    }

    // No anon-safe Realtime subscription exists for this table yet (guest
    // reads go through list_my_special_orders, not direct RLS) -- same
    // polling fallback Experiences'/Dining's own my-reservations screens
    // already use, so a guest still sees a staff claim/complete without a
    // manual refresh.
    load()
    const interval = setInterval(load, POLL_INTERVAL_MS)
    return () => {
      cancelled = true
      clearInterval(interval)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token])

  const specialName = (id: string) => specials.find((s) => s.id === id)?.name ?? ''

  if (error) return <p className="text-center text-sm text-bad-ink">{error}</p>
  if (!orders) return <p className="text-center text-sm text-muted">{t('flow.loading')}</p>
  if (orders.length === 0) return <p className="text-center text-sm text-muted">{t('specials.myOrdersEmpty')}</p>

  return (
    <div className="space-y-3">
      {orders.map((order) => (
        <OrderCard
          key={order.id}
          order={order}
          specialName={specialName(order.special_id)}
          token={token}
          onSessionExpired={onSessionExpired}
          onCancelled={(updated) => {
            setOrders((prev) => prev?.map((o) => (o.id === updated.id ? updated : o)) ?? null)
          }}
        />
      ))}
    </div>
  )
}

function OrderCard({ order, specialName, token, onSessionExpired, onCancelled }: {
  order: SpecialOrder
  specialName: string
  token: string
  onSessionExpired: () => void
  onCancelled: (updated: SpecialOrder) => void
}) {
  const { t } = useLocale()
  const [cancelling, setCancelling] = useState(false)
  const [cancelError, setCancelError] = useState<string | null>(null)
  const cancellable = isCancellable(order)

  async function handleCancel() {
    setCancelling(true)
    setCancelError(null)
    try {
      const updated = await cancelSpecialOrder(token, order.id)
      onCancelled(updated)
    } catch (cause) {
      if (isInvalidSessionError(cause)) {
        onSessionExpired()
        return
      }
      setCancelError(t('specials.cancelError'))
    } finally {
      setCancelling(false)
    }
  }

  return (
    <Card>
      <CardBody>
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-sm font-semibold text-foreground">{specialName}</p>
            {order.quantity != null && <p className="mt-0.5 text-xs text-muted">{t('specials.quantity')}: {order.quantity}</p>}
          </div>
          <div className="flex shrink-0 flex-col items-end gap-1.5">
            <StatusBadge status={order.status} label={t(`specials.myStatus.${order.status}`)} />
            {cancellable && (
              <button type="button" disabled={cancelling} onClick={() => void handleCancel()} className="cursor-pointer text-xs text-muted hover:text-bad-ink disabled:cursor-wait">
                {t('status.cancel')}
              </button>
            )}
          </div>
        </div>
        {cancelError && <p className="mt-1.5 text-xs text-bad-ink">{cancelError}</p>}
      </CardBody>
    </Card>
  )
}
