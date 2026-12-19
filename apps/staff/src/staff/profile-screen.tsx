import { LogOut } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/lib/auth-context'
import { useLocale } from '@/lib/i18n/locale-context'
import { logout } from '@/lib/staff-api'
import { LanguageToggle } from '@/components/language-toggle'
import { TextSizeToggle } from '@/components/text-size-toggle'
import { Button } from '@/components/ui/button'

export function ProfileScreen() {
  const { staff } = useAuth()
  const { t } = useLocale()
  if (!staff) return null

  return (
    <div className="flex h-full flex-col overflow-y-auto px-5 pt-6">
      <div className="flex flex-col items-center gap-2 rounded-2xl border border-line bg-surface p-6 text-center">
        <div className="flex h-16 w-16 items-center justify-center rounded-full bg-accent text-2xl font-extrabold text-accent-ink">
          {staff.profile.name.charAt(0).toUpperCase()}
        </div>
        <p className="text-lg font-extrabold text-foreground">{staff.profile.name}</p>
        <p className="text-sm text-muted">{staff.property.name}</p>
      </div>

      <div className="mt-6 flex items-center justify-between rounded-2xl border border-line bg-surface p-4">
        <span className="text-sm font-semibold text-foreground">{t('uiScale.label')}</span>
        <TextSizeToggle align="right" />
      </div>
      <div className="mt-3 flex items-center justify-between rounded-2xl border border-line bg-surface p-4">
        <span className="text-sm font-semibold text-foreground">Lingua</span>
        <LanguageToggle align="right" />
      </div>

      <Button variant="secondary" size="lg" className="mt-6" onClick={() => void logout(supabase)}>
        <LogOut size={18} />
        {t('logout')}
      </Button>
    </div>
  )
}
