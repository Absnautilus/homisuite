import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Calendar, ChevronLeft, ChevronRight } from 'lucide-react'

// Same fixed-position + portaled-to-<body> idiom as Select.tsx's own
// computePanelPosition -- kept as a separate local copy rather than a
// shared import, since the two panels' sizes/shapes differ enough that
// sharing the function would just mean passing its two magic numbers in
// from both call sites instead of hardcoding them once each.
const PANEL_WIDTH = 280
const PANEL_HEIGHT = 320
const PANEL_GAP = 6

type PanelPosition = { left: number; top: number | 'auto'; bottom: number | 'auto' }

function computePanelPosition(trigger: HTMLElement): PanelPosition {
  const rect = trigger.getBoundingClientRect()
  const spaceBelow = window.innerHeight - rect.bottom
  const spaceAbove = rect.top
  const openUpward = spaceBelow < PANEL_HEIGHT + PANEL_GAP && spaceAbove > spaceBelow
  const left = Math.min(rect.left, window.innerWidth - PANEL_WIDTH - 8)
  return openUpward
    ? { left, top: 'auto', bottom: window.innerHeight - rect.top + PANEL_GAP }
    : { left, top: rect.bottom + PANEL_GAP, bottom: 'auto' }
}

const WEEKDAY_LABELS = ['lu', 'ma', 'me', 'gi', 've', 'sa', 'do']
const MONTH_LABELS = [
  'gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno',
  'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre',
]

function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

function toIso(year: number, month: number, day: number): string {
  return `${year}-${pad2(month + 1)}-${pad2(day)}`
}

function parseIso(value: string): { year: number; month: number; day: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!match) return null
  return { year: Number(match[1]), month: Number(match[2]) - 1, day: Number(match[3]) }
}

function formatDisplay(value: string): string {
  const parsed = parseIso(value)
  if (!parsed) return ''
  return `${pad2(parsed.day)}/${pad2(parsed.month + 1)}/${parsed.year}`
}

// Monday-first 6x7 grid, including the leading/trailing days of the
// adjacent months so every cell is filled (same layout a native date
// picker uses) -- those overflow days are shown dimmed and still
// clickable, since landing on "30 novembre" from "dicembre" and wanting
// to pick it is normal, not a mistake to block.
function buildGrid(year: number, month: number): { year: number; month: number; day: number; inMonth: boolean }[] {
  const firstOfMonth = new Date(year, month, 1)
  const firstWeekday = (firstOfMonth.getDay() + 6) % 7 // 0 = Monday
  const daysInMonth = new Date(year, month + 1, 0).getDate()
  const daysInPrevMonth = new Date(year, month, 0).getDate()
  const cells: { year: number; month: number; day: number; inMonth: boolean }[] = []
  for (let i = 0; i < firstWeekday; i++) {
    const day = daysInPrevMonth - firstWeekday + 1 + i
    const prevMonth = month === 0 ? 11 : month - 1
    const prevYear = month === 0 ? year - 1 : year
    cells.push({ year: prevYear, month: prevMonth, day, inMonth: false })
  }
  for (let day = 1; day <= daysInMonth; day++) cells.push({ year, month, day, inMonth: true })
  while (cells.length < 42) {
    const last = cells[cells.length - 1]
    const nextDay = last.day + 1
    const overflowsMonth = new Date(last.year, last.month + 1, 0).getDate() < nextDay
    const nextMonth = overflowsMonth ? (last.month === 11 ? 0 : last.month + 1) : last.month
    const nextYear = overflowsMonth ? (last.month === 11 ? last.year + 1 : last.year) : last.year
    cells.push({ year: nextYear, month: nextMonth, day: overflowsMonth ? 1 : nextDay, inMonth: false })
  }
  return cells
}

// 15-minute increments for a plain <Select> time field -- reuses the
// existing custom dropdown (same look as any other Select, e.g. "Stato")
// instead of a second bespoke popup: a flat list needs no calendar-style
// layout DateField's own panel exists for.
export const TIME_OPTIONS: string[] = Array.from({ length: 96 }, (_, i) => {
  const hours = Math.floor(i / 4)
  const minutes = (i % 4) * 15
  return `${pad2(hours)}:${pad2(minutes)}`
})

interface DateFieldProps {
  id?: string
  value: string // ISO yyyy-mm-dd, or '' for unset
  onChange: (value: string) => void
  placeholder?: string
}

// A custom-styled calendar popup, same reasoning as Select.tsx's own
// listbox: the browser/OS-rendered native <input type="date"> picker
// doesn't match the app's own dark theme or accent color at all (shows
// up as a stock grey/white widget regardless of the page around it).
export function DateField({ id, value, onChange, placeholder }: DateFieldProps) {
  const today = new Date()
  const parsed = parseIso(value)
  const [open, setOpen] = useState(false)
  const [viewYear, setViewYear] = useState(parsed?.year ?? today.getFullYear())
  const [viewMonth, setViewMonth] = useState(parsed?.month ?? today.getMonth())
  const [panelPosition, setPanelPosition] = useState<PanelPosition | null>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const next = parseIso(value)
    setViewYear(next?.year ?? today.getFullYear())
    setViewMonth(next?.month ?? today.getMonth())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  useEffect(() => {
    if (!open) return
    function onPointerDown(event: MouseEvent) {
      const target = event.target as Node
      if (rootRef.current?.contains(target)) return
      if (panelRef.current?.contains(target)) return
      setOpen(false)
    }
    document.addEventListener('mousedown', onPointerDown)
    return () => document.removeEventListener('mousedown', onPointerDown)
  }, [open])

  useLayoutEffect(() => {
    if (!open || !triggerRef.current) return
    setPanelPosition(computePanelPosition(triggerRef.current))
    function reposition() {
      if (triggerRef.current) setPanelPosition(computePanelPosition(triggerRef.current))
    }
    window.addEventListener('scroll', reposition, true)
    window.addEventListener('resize', reposition)
    return () => {
      window.removeEventListener('scroll', reposition, true)
      window.removeEventListener('resize', reposition)
    }
  }, [open])

  function shiftMonth(delta: number) {
    let nextMonth = viewMonth + delta
    let nextYear = viewYear
    if (nextMonth < 0) { nextMonth = 11; nextYear -= 1 }
    else if (nextMonth > 11) { nextMonth = 0; nextYear += 1 }
    setViewMonth(nextMonth)
    setViewYear(nextYear)
  }

  function pick(year: number, month: number, day: number) {
    onChange(toIso(year, month, day))
    setOpen(false)
  }

  const grid = buildGrid(viewYear, viewMonth)
  const todayIso = toIso(today.getFullYear(), today.getMonth(), today.getDate())

  return (
    <div ref={rootRef} className="date-field-root">
      <input type="hidden" id={id} value={value} readOnly />
      <button
        ref={triggerRef}
        type="button"
        className="select-trigger"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <span className={value ? undefined : 'muted'}>{value ? formatDisplay(value) : (placeholder ?? 'gg/mm/aaaa')}</span>
        <Calendar size={16} aria-hidden="true" />
      </button>
      {open && panelPosition && createPortal(
        <div
          ref={panelRef}
          role="dialog"
          aria-label="Seleziona data"
          className="date-field-panel"
          style={{ position: 'fixed', left: panelPosition.left, top: panelPosition.top, bottom: panelPosition.bottom, zIndex: 1000 }}
        >
          <div className="date-field-header">
            <button type="button" onClick={() => shiftMonth(-1)} aria-label="Mese precedente"><ChevronLeft size={16} /></button>
            <strong>{MONTH_LABELS[viewMonth]} {viewYear}</strong>
            <button type="button" onClick={() => shiftMonth(1)} aria-label="Mese successivo"><ChevronRight size={16} /></button>
          </div>
          <div className="date-field-weekdays">
            {WEEKDAY_LABELS.map((label) => <span key={label}>{label}</span>)}
          </div>
          <div className="date-field-grid">
            {grid.map((cell) => {
              const iso = toIso(cell.year, cell.month, cell.day)
              return (
                <button
                  key={iso}
                  type="button"
                  className={`date-field-cell${cell.inMonth ? '' : ' is-outside'}${iso === value ? ' is-selected' : ''}${iso === todayIso ? ' is-today' : ''}`}
                  onClick={() => pick(cell.year, cell.month, cell.day)}
                >
                  {cell.day}
                </button>
              )
            })}
          </div>
          <div className="date-field-footer">
            <button type="button" className="translations-toggle" onClick={() => { onChange(''); setOpen(false) }}>Cancella</button>
            <button type="button" className="translations-toggle" onClick={() => pick(today.getFullYear(), today.getMonth(), today.getDate())}>Oggi</button>
          </div>
        </div>,
        document.body,
      )}
    </div>
  )
}
