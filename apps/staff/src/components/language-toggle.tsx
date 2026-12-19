import { useEffect, useRef, useState } from 'react'
import { dropdownTransitionClassName, useDropdownTransition } from '@homisuite/ui'
import { LOCALES } from '@/lib/i18n/locales'
import { useLocale } from '@/lib/i18n/locale-context'
import { FlagIcon } from '@/components/flag-icon'
import { cn } from '@/lib/cn'

export function LanguageToggle({ dark = false, align = 'center' }: { dark?: boolean; align?: 'center' | 'right' } = {}) {
  const { locale, setLocale } = useLocale()
  const [open, setOpen] = useState(false)
  const { state, mounted } = useDropdownTransition(open)
  const rootRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    function onClickOutside(e: MouseEvent) {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onClickOutside)
    return () => document.removeEventListener('mousedown', onClickOutside)
  }, [open])

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label="Lingua"
        aria-expanded={open}
        className={cn(
          'flex h-11 w-11 cursor-pointer items-center justify-center rounded-full transition-colors',
          dark ? 'hover:bg-white/10' : 'border border-line shadow-sm hover:border-accent-soft-line',
        )}
      >
        <FlagIcon code={locale} className="h-6 w-6" />
      </button>
      {mounted && (
        <div
          data-origin={align === 'right' ? 'top-right' : 'top-left'}
          className={dropdownTransitionClassName(
            state,
            cn(
              'absolute z-10 mt-2 flex w-44 flex-col gap-1 rounded-2xl border border-line bg-white p-2 shadow-lg',
              align === 'right' ? 'right-0' : 'left-1/2 -translate-x-1/2',
            ),
          )}
        >
          {LOCALES.map((l) => (
            <button
              key={l.code}
              type="button"
              onClick={() => {
                setLocale(l.code)
                setOpen(false)
              }}
              className={cn(
                'flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-sm font-semibold transition-colors hover:bg-surface-2',
                l.code === locale && 'bg-accent-soft text-accent',
              )}
            >
              <FlagIcon code={l.code} className="h-5 w-5 shrink-0" />
              <span className="flex-1">{l.label}</span>
              {l.code === locale && (
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="20 6 9 17 4 12" />
                </svg>
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
