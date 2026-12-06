import type { ShiftCode } from '../preview/fixtures'

export interface ShiftCalendarEvent {
  year: number
  month: number
  day: number
  code: string
}

const TIME_RANGE = /^(\d{2}):(\d{2})[–-](\d{2}):(\d{2})$/

function escapeIcs(value: string) {
  return value.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n')
}

function dateStamp(date: Date) {
  return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z')
}

function localDate(year: number, month: number, day: number, hour = 0, minute = 0) {
  return `${year}${String(month).padStart(2, '0')}${String(day).padStart(2, '0')}T${String(hour).padStart(2, '0')}${String(minute).padStart(2, '0')}00`
}

function compactDate(year: number, month: number, day: number) {
  return `${year}${String(month).padStart(2, '0')}${String(day).padStart(2, '0')}`
}

export function generateShiftCalendarIcs(
  personId: string,
  codes: ShiftCode[],
  events: ShiftCalendarEvent[],
  now = new Date(),
) {
  const definitions = new Map(codes.map((code) => [code.code, code]))
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Homisuite//Turni//IT', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH']

  for (const event of events) {
    const definition = definitions.get(event.code)
    if (!definition || event.code === 'R') continue
    // compactDate, not raw year/month/day: unpadded, month=1/day=15 and
    // month=11/day=5 both read "115" and collide into the same UID --
    // calendar clients key on UID for dedup/update, so a real export could
    // silently lose one of the two actual shifts that collided.
    const uid = `${personId}-${compactDate(event.year, event.month, event.day)}-${event.code}@turni.homisuite`
    lines.push('BEGIN:VEVENT', `UID:${escapeIcs(uid)}`, `DTSTAMP:${dateStamp(now)}`)

    const time = definition.time.match(TIME_RANGE)
    if (time) {
      const [, startHour, startMinute, endHour, endMinute] = time
      const start = new Date(event.year, event.month - 1, event.day, Number(startHour), Number(startMinute))
      const end = new Date(event.year, event.month - 1, event.day, Number(endHour), Number(endMinute))
      if (end <= start) end.setDate(end.getDate() + 1)
      lines.push(
        `DTSTART:${localDate(start.getFullYear(), start.getMonth() + 1, start.getDate(), start.getHours(), start.getMinutes())}`,
        `DTEND:${localDate(end.getFullYear(), end.getMonth() + 1, end.getDate(), end.getHours(), end.getMinutes())}`,
      )
    } else {
      const end = new Date(event.year, event.month - 1, event.day + 1)
      lines.push(
        `DTSTART;VALUE=DATE:${compactDate(event.year, event.month, event.day)}`,
        `DTEND;VALUE=DATE:${compactDate(end.getFullYear(), end.getMonth() + 1, end.getDate())}`,
      )
    }

    lines.push(`SUMMARY:${escapeIcs(`${definition.code} · ${definition.label}`)}`, 'END:VEVENT')
  }

  lines.push('END:VCALENDAR')
  return `${lines.join('\r\n')}\r\n`
}

function isIosSafari() {
  const ua = navigator.userAgent
  // Modern iPadOS reports as "MacIntel" with a touch screen, not "iPad" --
  // maxTouchPoints is the standard way to tell it apart from a real Mac.
  return /iP(hone|od|ad)/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
}

export function downloadShiftCalendar(filename: string, content: string) {
  if (isIosSafari()) {
    // iOS/iPadOS Safari doesn't honor <a download> on a blob: URL -- it
    // opens the raw .ics text in the tab instead of handing it to
    // Calendar. A direct data: URI navigation is what it actually
    // recognizes and offers to add to Calendar.
    window.location.href = `data:text/calendar;charset=utf-8,${encodeURIComponent(content)}`
    return
  }
  const url = URL.createObjectURL(new Blob([content], { type: 'text/calendar;charset=utf-8' }))
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  anchor.click()
  URL.revokeObjectURL(url)
}
