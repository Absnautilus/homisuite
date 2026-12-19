import { toneClasses } from '@/lib/status-colors'
import { cn } from '@/lib/cn'

export function StatusPill({ label, tone, className }: { label: string; tone: 'bad' | 'wait' | 'prog' | 'ok'; className?: string }) {
  const { bg, ink } = toneClasses(tone)
  return <span className={cn('inline-flex items-center rounded-full px-2.5 py-1 text-xs font-bold', bg, ink, className)}>{label}</span>
}

export function StatusCircle({ label, tone, className }: { label: string; tone: 'bad' | 'wait' | 'prog' | 'ok'; className?: string }) {
  const { dot } = toneClasses(tone)
  return (
    <div className={cn('flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-sm font-extrabold text-white', dot, className)}>
      {label}
    </div>
  )
}
