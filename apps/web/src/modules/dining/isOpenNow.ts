// "Aperto adesso" for one restaurant, from its own restaurant_hours rows --
// computed in the PROPERTY's timezone (same reasoning as todayIso.ts), not
// the browser's, so a guest-facing badge and a staff one always agree.
// Handles a range that crosses midnight (closes_at <= opens_at, e.g. a bar
// open 22:00-02:00): that slot is read as "open from opens_at tonight
// through closes_at the next day", and still-open-from-last-night is
// checked against yesterday's own rows.
const WEEKDAY_INDEX: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 }

export interface OpenHoursRange {
  day_of_week: number
  opens_at: string
  closes_at: string
}

export function isOpenNow(hours: OpenHoursRange[], timezone: string, now: Date = new Date()): boolean {
  if (hours.length === 0) return false
  const weekdayShort = new Intl.DateTimeFormat('en-US', { timeZone: timezone, weekday: 'short' }).format(now)
  const dayOfWeek = WEEKDAY_INDEX[weekdayShort] ?? now.getDay()
  const yesterday = (dayOfWeek + 6) % 7
  const currentTime = new Intl.DateTimeFormat('en-GB', { timeZone: timezone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(now)

  for (const h of hours) {
    const opens = h.opens_at.slice(0, 5)
    const closes = h.closes_at.slice(0, 5)
    const crossesMidnight = closes <= opens
    if (h.day_of_week === dayOfWeek) {
      if (crossesMidnight ? currentTime >= opens : currentTime >= opens && currentTime < closes) return true
    } else if (h.day_of_week === yesterday && crossesMidnight && currentTime < closes) {
      return true
    }
  }
  return false
}
