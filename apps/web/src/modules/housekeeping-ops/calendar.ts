import type { CalendarActivity, CalendarRecurrence } from './types'

// Dates are plain 'YYYY-MM-DD' strings throughout: they compare correctly as
// text, and the arithmetic below runs in UTC so no timezone can shift a day.
type Schedule = Pick<CalendarActivity, 'scheduled_date' | 'recurrence' | 'recurrence_until' | 'completed_dates'>

const MONTHS_BETWEEN: Record<Exclude<CalendarRecurrence, 'none' | 'weekly'>, number> = {
  monthly: 1,
  quarterly: 3,
  semiannual: 6,
  yearly: 12,
}

export function addDays(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10)
}

// The 31st falls back to the last day of shorter months.
export function addMonths(iso: string, months: number): string {
  const [y, m, d] = iso.split('-').map(Number)
  const lastDay = new Date(Date.UTC(y, m + months, 0)).getUTCDate()
  return new Date(Date.UTC(y, m - 1 + months, Math.min(d, lastDay))).toISOString().slice(0, 10)
}

// Always counted from the first date, so Jan 31 -> Feb 28 -> Mar 31.
function plannedDates(activity: Schedule, to: string): string[] {
  const { scheduled_date: first, recurrence, recurrence_until: until } = activity
  const end = until && until < to ? until : to
  if (first > end) return []
  if (recurrence === 'none') return [first]
  const dates: string[] = []
  for (let n = 0; ; n += 1) {
    const date = recurrence === 'weekly' ? addDays(first, n * 7) : addMonths(first, n * MONTHS_BETWEEN[recurrence])
    if (date > end) return dates
    dates.push(date)
  }
}

// Completed dates stay visible even if the series was moved afterwards.
export function occurrencesBetween(activity: Schedule, from: string, to: string): string[] {
  return [...new Set([...plannedDates(activity, to), ...activity.completed_dates])]
    .filter((date) => date >= from && date <= to)
    .sort()
}

// The latest occurrence before today if it was never done. One per activity:
// a weekly job skipped for months is one thing to do, not twenty.
export function overdueDate(activity: Schedule, today: string): string | null {
  const last = plannedDates(activity, addDays(today, -1)).at(-1)
  if (!last || activity.completed_dates.some((date) => date >= last)) return null
  return last
}

// Whole weeks, Monday to Sunday, covering the month of `month` ('YYYY-MM').
export function monthGrid(month: string): string[] {
  const first = `${month}-01`
  const last = addDays(addMonths(first, 1), -1)
  const weekday = (iso: string) => (new Date(`${iso}T00:00:00Z`).getUTCDay() + 6) % 7
  const days: string[] = []
  for (let day = addDays(first, -weekday(first)); day <= addDays(last, 6 - weekday(last)); day = addDays(day, 1)) days.push(day)
  return days
}
