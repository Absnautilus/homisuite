import { useState, type FormEvent } from 'react'
import { LanguageToggle } from '@/components/language-toggle'
import { TextSizeToggle } from '@/components/text-size-toggle'
import { Button } from '@/components/ui/button'
import { FieldError, FieldGroup, Input, Label } from '@/components/ui/field'
import { PreArrivalScreen } from '@/guest/pre-arrival-screen'
import { getPreLoginHotelLogoUrl, guestLogin } from '@/lib/guest-api'
import { getHotelBrandColor, getHotelName } from '@/lib/env'
import { brandColorStyle } from '@/lib/brand-color'
import { cn } from '@/lib/cn'
import { useLocale } from '@/lib/i18n/locale-context'

// apps/guest is its own deployment now, one shared domain for every hotel,
// separate from the staff shell (apps/web) -- there's no local /staff route
// to link to anymore. Optional: set VITE_STAFF_APP_URL to the shell's real
// URL to show the prompt; omit it to hide the prompt entirely rather than
// link nowhere.
const STAFF_APP_URL = import.meta.env.VITE_STAFF_APP_URL as string | undefined

// The one entry point on this domain splits in two here rather than as a
// separate bypass page: a guest who hasn't arrived yet has no room/PIN to
// log in with, but still needs a way to reach the four pre-arrival-capable
// modules (see pre-arrival-screen.tsx) without staff ever creating an
// account for them.
type EntryTab = 'in_stay' | 'pre_arrival'

export function LoginScreen({ onSuccess }: { onSuccess: (token: string) => void }) {
  const { t } = useLocale()
  const hotelName = getHotelName()
  const brandColor = getHotelBrandColor()
  const logoUrl = getPreLoginHotelLogoUrl()
  const hasBrandColor = Boolean(brandColor)
  const hasCustomLogo = Boolean(logoUrl)
  const [tab, setTab] = useState<EntryTab>('in_stay')
  const [roomNumber, setRoomNumber] = useState('')
  const [pin, setPin] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    setPending(true)
    try {
      const token = await guestLogin(roomNumber.trim(), pin.trim())
      if (!token) {
        setError(t('login.genericError'))
        return
      }
      onSuccess(token)
    } catch {
      setError(t('login.genericError'))
    } finally {
      setPending(false)
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4" style={brandColorStyle({ hotel_brand_color: brandColor })}>
      <div className="w-full max-w-sm">
        <div className="rounded-lg border border-line bg-surface p-9 shadow-md">
          <span
            className={cn(
              'mx-auto mb-4 flex h-[50px] w-[50px] items-center justify-center rounded-md shadow-[0_8px_20px_-6px_var(--accent)]',
              !hasBrandColor && hasCustomLogo && 'bg-white p-1',
            )}
          >
            <img src={logoUrl || '/icon-192.png'} alt="" className="h-full w-full rounded object-contain" />
          </span>
          <div className="text-center text-[0.625rem] font-extrabold uppercase tracking-wider text-accent">Homisuite</div>

          <div className="mx-auto mt-4 flex gap-1 rounded-md bg-surface-2 p-1">
            <EntryTabButton active={tab === 'in_stay'} onClick={() => setTab('in_stay')}>
              {t('login.tabInStay')}
            </EntryTabButton>
            <EntryTabButton active={tab === 'pre_arrival'} onClick={() => setTab('pre_arrival')}>
              {t('login.tabPreArrival')}
            </EntryTabButton>
          </div>

          {tab === 'in_stay' ? (
            <>
              <h1 className="mt-4 text-center font-head text-[1.1875rem] font-extrabold text-foreground">
                {hotelName ? t('login.titleWithHotel', { hotel: hotelName }) : t('login.title')}
              </h1>
              <p className="mx-auto mt-1.5 max-w-[230px] text-center text-xs leading-relaxed text-muted">{t('login.subtitle')}</p>

              <form onSubmit={onSubmit} className="mt-7 flex flex-col gap-3.5">
                <FieldGroup>
                  <Label htmlFor="roomNumber" required>
                    {t('login.room')}
                  </Label>
                  <Input
                    id="roomNumber"
                    inputMode="numeric"
                    autoComplete="off"
                    required
                    value={roomNumber}
                    onChange={(e) => setRoomNumber(e.target.value)}
                  />
                </FieldGroup>
                <FieldGroup>
                  <Label htmlFor="pin" required>
                    {t('login.pin')}
                  </Label>
                  <Input
                    id="pin"
                    inputMode="numeric"
                    pattern="[0-9]{4}"
                    maxLength={4}
                    autoComplete="off"
                    required
                    value={pin}
                    onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                    className="text-center font-mono text-base tracking-[0.5em]"
                  />
                </FieldGroup>
                <FieldError>{error ?? undefined}</FieldError>
                <Button type="submit" disabled={pending} className="mt-1 w-full">
                  {pending ? t('login.submitPending') : t('login.submit')}
                </Button>
              </form>
            </>
          ) : (
            <>
              <h1 className="mt-4 text-center font-head text-[1.1875rem] font-extrabold text-foreground">
                {t('login.preArrivalTitle')}
              </h1>
              <div className="mt-5">
                <PreArrivalScreen />
              </div>
            </>
          )}
        </div>
        {STAFF_APP_URL ? (
          <p className="mt-6 text-center text-[0.71875rem] text-muted">
            {t('login.staffPrompt')} <a href={STAFF_APP_URL} className="font-semibold text-accent hover:underline">{t('login.staffLink')}</a>
          </p>
        ) : null}
        <div className="mt-4 flex justify-center gap-2">
          <TextSizeToggle />
          <LanguageToggle />
        </div>
      </div>
    </div>
  )
}

function EntryTabButton({ active, onClick, children }: { active: boolean; onClick: () => void; children: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'flex-1 cursor-pointer rounded px-2.5 py-2 text-[0.78125rem] font-semibold transition-colors',
        active ? 'bg-white text-foreground shadow-sm' : 'text-muted hover:text-foreground',
      )}
    >
      {children}
    </button>
  )
}
