import type { ButtonHTMLAttributes } from 'react'
import { cn } from '@/lib/cn'

type Variant = 'primary' | 'secondary' | 'success' | 'danger' | 'ghost' | 'outline'
type Size = 'sm' | 'md' | 'lg'

const variants: Record<Variant, string> = {
  primary: 'border border-transparent bg-accent text-accent-ink hover:brightness-[1.06] active:brightness-[.92] disabled:opacity-45',
  secondary: 'border border-line-strong bg-surface text-foreground/75 hover:bg-surface-2 active:bg-line disabled:opacity-45',
  success: 'border border-ok-line bg-ok-bg text-ok-ink hover:brightness-[1.04] disabled:opacity-45',
  danger: 'border border-bad-ink/25 bg-bad-bg text-bad-ink hover:bg-bad-ink/15 disabled:opacity-45',
  ghost: 'border border-transparent bg-transparent text-foreground/70 hover:bg-surface-2 active:bg-line disabled:opacity-45',
  outline: 'border border-line-strong bg-surface text-foreground/70 hover:bg-surface-2 active:bg-line disabled:opacity-45',
}

// "lg" exists for this app specifically: low-digital-literacy accessibility
// means every primary action (unlock, mark a room ready, resolve a ticket)
// gets a full-width, thumb-sized tap target, not just the guest app's
// compact "md".
const sizes: Record<Size, string> = {
  sm: 'h-8 px-3 text-xs',
  md: 'h-11 px-[18px] text-[13.5px]',
  lg: 'h-14 px-5 text-base',
}

const base =
  'inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-md font-bold transition-[filter,background-color,border-color,box-shadow] disabled:cursor-not-allowed cursor-pointer'

export function Button({ variant = 'primary', size = 'md', className, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: Size }) {
  return <button className={cn(base, variants[variant], sizes[size], className)} {...props} />
}
