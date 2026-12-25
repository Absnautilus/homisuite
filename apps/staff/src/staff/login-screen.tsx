import { useState, type FormEvent } from 'react'
import { supabase } from '@/lib/supabase'
import { login } from '@/lib/staff-api'
import { unlockAudio } from '@/lib/beep'
import { useLocale } from '@/lib/i18n/locale-context'
import { LanguageToggle } from '@/components/language-toggle'
import { TextSizeToggle } from '@/components/text-size-toggle'
import { Button } from '@/components/ui/button'
import { FieldError, FieldGroup, Input, Label } from '@/components/ui/field'

export function LoginScreen() {
  const { t } = useLocale()
  const [username, setUsername] = useState('')
  const [pin, setPin] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (!username.trim() || pin.length !== 6) return
    // Real user-gesture call stack -- this is the one tap guaranteed to
    // happen before a realtime-triggered alert ever needs to play (see
    // unlockAudio's own comment in lib/beep.ts).
    unlockAudio()
    setError(null)
    setPending(true)
    try {
      await login(supabase, username, pin)
    } catch {
      setError(t('login.genericError'))
    } finally {
      setPending(false)
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="w-full max-w-sm">
        <div className="rounded-lg border border-line bg-surface p-8 shadow-md">
          <div className="mx-auto mb-4 flex h-[52px] w-[52px] items-center justify-center rounded-xl bg-accent text-xl font-extrabold text-accent-ink">h</div>
          <div className="text-center text-xs font-extrabold uppercase tracking-wider text-accent">Homisuite Staff</div>
          <h1 className="mt-1 text-center font-head text-xl font-extrabold text-foreground">{t('login.title')}</h1>
          <p className="mx-auto mt-1.5 max-w-[260px] text-center text-sm leading-relaxed text-muted">{t('login.subtitle')}</p>

          <form onSubmit={onSubmit} className="mt-7 flex flex-col gap-1">
            <FieldGroup>
              <Label htmlFor="username">{t('login.username')}</Label>
              <Input
                id="username"
                autoComplete="username"
                autoCapitalize="none"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
              />
            </FieldGroup>
            <FieldGroup>
              <Label htmlFor="pin">{t('login.pin')}</Label>
              <Input
                id="pin"
                inputMode="numeric"
                pattern="[0-9]{6}"
                maxLength={6}
                autoComplete="off"
                required
                value={pin}
                onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                className="text-center font-mono text-xl tracking-[0.4em]"
              />
            </FieldGroup>
            <FieldError>{error ?? undefined}</FieldError>
            <Button type="submit" size="lg" disabled={pending} className="mt-2 w-full">
              {pending ? t('login.submitPending') : t('login.submit')}
            </Button>
          </form>
        </div>
        <div className="mt-5 flex justify-center gap-2">
          <TextSizeToggle />
          <LanguageToggle />
        </div>
      </div>
    </div>
  )
}
