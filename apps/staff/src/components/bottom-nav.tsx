import { Bell, ClipboardList, Home, MessageCircle, User, Wrench } from 'lucide-react'
import { useLocale } from '@/lib/i18n/locale-context'
import { cn } from '@/lib/cn'

export type NavKey = 'home' | 'rooms' | 'tickets' | 'requests' | 'messages' | 'profile'

export function BottomNav({ active, onNavigate, showRooms, showTickets }: { active: NavKey; onNavigate: (key: NavKey) => void; showRooms: boolean; showTickets: boolean }) {
  const { t } = useLocale()
  // Always shown, regardless of department: guest_requests spans
  // reception/housekeeping/maintenance/porter, and RLS already scopes which
  // rows a given operatore's session can see -- there's no client-side
  // department gate to apply here the way showRooms/showTickets do.
  const items: { key: NavKey; label: string; icon: typeof Home; show: boolean }[] = [
    { key: 'home', label: t('nav.home'), icon: Home, show: true },
    { key: 'rooms', label: t('nav.rooms'), icon: ClipboardList, show: showRooms },
    { key: 'tickets', label: t('nav.tickets'), icon: Wrench, show: showTickets },
    { key: 'requests', label: t('nav.requests'), icon: Bell, show: true },
    // Hotel-wide, same as app.homisuite's own Messaggi nav entry -- shown
    // regardless of department, not just to housekeeping/maintenance.
    { key: 'messages', label: t('nav.messages'), icon: MessageCircle, show: true },
    { key: 'profile', label: t('nav.profile'), icon: User, show: true },
  ]
  return (
    <nav className="flex h-[4.75rem] items-center border-t border-line bg-surface">
      {items.filter((item) => item.show).map((item) => {
        const Icon = item.icon
        const isActive = item.key === active
        return (
          <button
            key={item.key}
            type="button"
            onClick={() => onNavigate(item.key)}
            className={cn('flex flex-1 flex-col items-center gap-1 py-1', isActive ? 'text-accent' : 'text-muted')}
          >
            <Icon size={21} strokeWidth={2} />
            <span className={cn('text-[0.65625rem]', isActive ? 'font-bold' : 'font-semibold')}>{item.label}</span>
          </button>
        )
      })}
    </nav>
  )
}
