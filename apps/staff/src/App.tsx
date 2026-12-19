import { LocaleProvider } from '@/lib/i18n/locale-context'
import { UiScaleProvider } from '@/lib/ui-scale-context'
import { AuthProvider } from '@/lib/auth-context'
import { StaffApp } from '@/staff/staff-app'

export function App() {
  return (
    <LocaleProvider>
      <UiScaleProvider>
        <AuthProvider>
          <StaffApp />
        </AuthProvider>
      </UiScaleProvider>
    </LocaleProvider>
  )
}
