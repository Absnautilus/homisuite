import { useLocale } from '@/lib/i18n/locale-context'
import { cn } from '@/lib/cn'
import type { StayBadge as StayBadgeValue } from '@/lib/staff-api'

// Deliberately not one of the 4 room/ticket-status tones (status-colors.ts) --
// this says something about the guest's stay, not about the cleaning task
// itself, so it reads as a separate, neutral fact rather than another stage
// in the same progression. --off-bg/--off-ink (staff-theme.css) is the one
// token pair in this app's palette that was never claimed by a task status.
export function StayBadge({ value, className }: { value: StayBadgeValue; className?: string }) {
  const { t } = useLocale()
  return (
    <span className={cn('inline-flex items-center rounded-full bg-off-bg px-2.5 py-1 text-xs font-bold text-off-ink', className)}>
      {t(value === 'departure' ? 'stay.departure' : 'stay.staying')}
    </span>
  )
}
