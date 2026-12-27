import { BellOff } from 'lucide-react'
import { useLocale } from '@/lib/i18n/locale-context'
import { cn } from '@/lib/cn'
import type { StayBadgeInfo } from '@/lib/staff-api'

// Deliberately not one of the 4 room/ticket-status tones (status-colors.ts) --
// this says something about the guest's stay, not about the cleaning task
// itself, so it reads as a separate, neutral fact rather than another stage
// in the same progression. --off-bg/--off-ink (staff-theme.css) is the one
// token pair in this app's palette that was never claimed by a task status.
export function StayBadge({ info, className }: { info: StayBadgeInfo; className?: string }) {
  const { t } = useLocale()
  return (
    <span className={cn('inline-flex items-center rounded-full bg-off-bg px-2.5 py-1 text-xs font-bold text-off-ink', className)}>
      {info.badge === 'departure' ? t('stay.departure') : info.night != null ? t('stay.stayingNight', { night: info.night }) : t('stay.staying')}
    </span>
  )
}

// Same neutral off-bg/off-ink pair as StayBadge -- "don't clean this room"
// is a fact about the guest's stay, not a stage of the cleaning task, so it
// gets the same visual family rather than one of the 4 status tones.
export function DndBadge({ className }: { className?: string }) {
  const { t } = useLocale()
  return (
    <span className={cn('inline-flex items-center gap-1 rounded-full bg-off-bg px-2.5 py-1 text-xs font-bold text-off-ink', className)}>
      <BellOff size={12} /> {t('room.doNotDisturb')}
    </span>
  )
}
