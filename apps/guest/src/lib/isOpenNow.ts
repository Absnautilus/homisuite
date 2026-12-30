// Mirrors apps/web/src/modules/dining/isOpenNow.ts -- kept as a separate
// file here rather than shared across the two apps, same as every other
// Dining type/helper already duplicated between them (see DiningRestaurant
// in lib/types.ts).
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
