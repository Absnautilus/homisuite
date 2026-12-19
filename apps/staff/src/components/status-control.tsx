import { toneClasses } from '@/lib/status-colors'
import { cn } from '@/lib/cn'

export interface StatusOption {
  key: string
  label: string
  tone: 'bad' | 'wait' | 'prog' | 'ok'
  disabled?: boolean
}

// Big, tappable segments (not a native <select>): the one control every
// screen in this app routes a status change through, per the
// low-digital-literacy brief -- large hit targets, the current choice
// always visible, no typing.
export function StatusControl({ options, value, onChange, busy }: { options: StatusOption[]; value: string; onChange: (key: string) => void; busy?: boolean }) {
  return (
    <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
      {options.map((option) => {
        const active = option.key === value
        const { bg, ink, dot } = toneClasses(option.tone)
        return (
          <button
            key={option.key}
            type="button"
            disabled={busy || option.disabled}
            onClick={() => onChange(option.key)}
            className={cn(
              'flex min-h-16 flex-col items-center justify-center gap-1.5 rounded-xl border-[1.5px] px-1 text-center text-xs font-bold leading-tight transition-colors disabled:cursor-not-allowed disabled:opacity-40',
              active ? cn(bg, ink, 'border-transparent') : 'border-line-strong bg-surface text-foreground',
            )}
          >
            <span className={cn('h-2.5 w-2.5 rounded-full', dot)} />
            {option.label}
          </button>
        )
      })}
    </div>
  )
}
