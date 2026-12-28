import { useState } from 'react'
import { useAuth } from '@/lib/auth-context'
import { useLocale } from '@/lib/i18n/locale-context'
import { BottomNav, type NavKey } from '@/components/bottom-nav'
import { LoginScreen } from '@/staff/login-screen'
import { HomeScreen } from '@/staff/home-screen'
import { RoomDetailScreen } from '@/staff/room-detail-screen'
import { MaintenanceDetailScreen } from '@/staff/maintenance-detail-screen'
import { RequestsScreen } from '@/staff/requests-screen'
import { ProfileScreen } from '@/staff/profile-screen'
import { MessagingScreen, type ThreadSelector } from '@/staff/messaging-screen'
import { MessageThreadScreen } from '@/staff/message-thread-screen'

type View = { tab: NavKey } | { tab: 'rooms'; roomTaskId: string } | { tab: 'tickets'; ticketId: string } | { tab: 'messages'; thread: ThreadSelector }

export function StaffApp() {
  const { session, staff, loading } = useAuth()
  const { t } = useLocale()
  const [view, setView] = useState<View>({ tab: 'home' })

  if (!session) return <LoginScreen />
  if (loading || !staff) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <p className="text-sm text-muted">{t('common.loading')}</p>
      </div>
    )
  }

  // Multi-department membership -- see the matching comment in home-screen.tsx.
  const showRooms = staff.profile.departments.includes('housekeeping') || staff.profile.role === 'admin'
  const showTickets = staff.profile.departments.includes('maintenance') || staff.profile.role === 'admin'
  const activeTab: NavKey = view.tab === 'rooms' ? 'rooms' : view.tab === 'tickets' ? 'tickets' : view.tab

  let body: React.JSX.Element
  if ('roomTaskId' in view) {
    body = <RoomDetailScreen roomTaskId={view.roomTaskId} onBack={() => setView({ tab: 'home' })} />
  } else if ('ticketId' in view) {
    body = <MaintenanceDetailScreen ticketId={view.ticketId} onBack={() => setView({ tab: 'home' })} />
  } else if ('thread' in view) {
    body = <MessageThreadScreen thread={view.thread} onBack={() => setView({ tab: 'messages' })} />
  } else if (view.tab === 'profile') {
    body = <ProfileScreen />
  } else if (view.tab === 'requests') {
    body = <RequestsScreen />
  } else if (view.tab === 'messages') {
    body = <MessagingScreen onOpenThread={(thread) => setView({ tab: 'messages', thread })} />
  } else {
    body = (
      <HomeScreen
        onOpenRoom={(id) => setView({ tab: 'rooms', roomTaskId: id })}
        onOpenTicket={(id) => setView({ tab: 'tickets', ticketId: id })}
      />
    )
  }

  return (
    <div className="mx-auto flex h-screen max-w-md flex-col bg-background">
      <div className="min-h-0 flex-1">{body}</div>
      <BottomNav active={activeTab} onNavigate={(tab) => setView({ tab })} showRooms={showRooms} showTickets={showTickets} />
    </div>
  )
}
