import { useEffect, useState } from 'react'
import { CreditCard } from 'lucide-react'
import { Card, CardBody } from '@/components/ui/card'
import { StatusBadge } from '@/components/ui/badge'
import { cancelSpecialOrder, createItemPaymentSession, fetchSpecialsCatalog, isInvalidSessionError, listMySpecialOrders } from '@/lib/guest-api'
import { cn } from '@/lib/cn'
import { useLocale } from '@/lib/i18n/locale-context'
import type { Special, SpecialOrder, SpecialOrderStatus } from '@/lib/types'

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

// Mirrors create-item-payment-session's own gross-price formula
// (loadSpecial in supabase/functions/create-item-payment-session) so the
// guest sees the same amount the Checkout Session will actually charge.
function specialTotal(order: SpecialOrder): number | null {
  if (order.unit_price == null) return null
  return order.unit_price * (order.quantity ?? 1) - order.discount_amount + order.surcharge_amount
}

// Once staff has accepted the order there's a real order to collect on;
// 'requested' might still be declined, 'cancelled' is terminal.
const PAYABLE_STATUSES = new Set<SpecialOrderStatus>(['in_progress', 'completed'])

function OrderCard({ order, specialName, token, onSessionExpired, onCancelled }: {
  order: SpecialOrder
  specialName: string
  token: string
  onSessionExpired: () => void
  onCancelled: (updated: SpecialOrder) => void
}) {
  const { t, locale } = useLocale()
  const [cancelling, setCancelling] = useState(false)
  const [cancelError, setCancelError] = useState<string | null>(null)
  const [payState, setPayState] = useState<'idle' | 'opening' | 'error'>('idle')
  const cancellable = isCancellable(order)
  const total = specialTotal(order)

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

  async function payNow() {
    setPayState('opening')
    try {
      const url = await createItemPaymentSession('specials', order.id)
      window.location.href = url
    } catch {
      setPayState('error')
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

        {total != null && total > 0 && PAYABLE_STATUSES.has(order.status) ? (
          <div className="mt-3 space-y-2 rounded-md bg-surface-2 p-3 text-sm">
            <div className="flex items-center justify-between">
              <p className="flex items-center gap-2 font-medium text-foreground">
                <CreditCard size={15} className="shrink-0 text-muted" /> {t('payment.title')}
              </p>
              <span className={cn(
                'rounded-sm px-2 py-0.5 text-[0.65625rem] font-bold uppercase tracking-wide',
                order.payment_status === 'paid' ? 'bg-ok-bg text-ok-ink' : 'bg-wait-bg text-wait-ink',
              )}>
                {order.payment_status === 'paid' ? t('payment.paid') : t('payment.unpaid')}
              </span>
            </div>
            <p className="pl-[23px] text-base font-semibold text-foreground">
              {total.toLocaleString(locale, { style: 'currency', currency: 'EUR' })}
            </p>
            {order.payment_status === 'paid' ? (
              <p className="pl-[23px] text-xs text-muted">
                {order.payment_method
                  ? t('payment.paidWith', { method: t(`payment.method${order.payment_method === 'card_pos' ? 'Pos' : order.payment_method === 'online' ? 'Online' : 'Cash'}`) })
                  : t('payment.paid')}
              </p>
            ) : (
              <div className="pl-[23px] space-y-1.5">
                <button
                  type="button"
                  onClick={() => void payNow()}
                  disabled={payState === 'opening'}
                  className="rounded-sm bg-accent px-3 py-2 text-xs font-semibold text-accent-ink disabled:opacity-60"
                >
                  {payState === 'opening' ? t('payment.opening') : t('payment.payNow')}
                </button>
                {payState === 'error' && <p className="text-xs text-bad-ink">{t('payment.error')}</p>}
              </div>
            )}
          </div>
        ) : null}
      </CardBody>
    </Card>
  )
}
