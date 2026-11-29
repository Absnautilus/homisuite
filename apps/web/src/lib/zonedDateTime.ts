// Converts between a UTC instant (ISO string, what the database stores)
// and the wall-clock date/time a specific IANA timezone shows for it --
// check-in/check-out must be entered and displayed in the PROPERTY's own
// timezone, never the browser's (see dining/todayIso.ts for the same
// problem solved for date-only values; this covers full date+time, in
// both directions).

function zonedParts(date: Date, timeZone: string): { year: string; month: string; day: string; hour: string; minute: string } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(date)
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? '00'
  return { year: get('year'), month: get('month'), day: get('day'), hour: get('hour'), minute: get('minute') }
}

// ISO instant -> "YYYY-MM-DDTHH:mm" wall-clock string as `timeZone` would
// display it. For the DatePicker/TimePicker split/join shape already used
// across this app.
export function isoToZonedLocal(iso: string, timeZone: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  const p = zonedParts(date, timeZone)
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`
}

// "YYYY-MM-DDTHH:mm" meant as a wall-clock moment IN `timeZone` -> ISO
// instant (UTC). No timezone-database library needed: treat the string as
// if it were already UTC, see what `timeZone` would display for that
// instant, and shift by the difference -- one pass is exact everywhere
// except the single ambiguous/skipped hour of a DST transition itself, an
// accepted gap for a hotel check-in/out form.
export function zonedLocalToIso(local: string, timeZone: string): string {
  const guessUtc = new Date(`${local}:00Z`)
  if (Number.isNaN(guessUtc.getTime())) return ''
  const shown = zonedParts(guessUtc, timeZone)
  const shownAsUtcMs = Date.UTC(Number(shown.year), Number(shown.month) - 1, Number(shown.day), Number(shown.hour), Number(shown.minute))
  return new Date(guessUtc.getTime() + (guessUtc.getTime() - shownAsUtcMs)).toISOString()
}
