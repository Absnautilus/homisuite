import { Clock3 } from 'lucide-react'
import type { HomeDashboardData } from '../homeDashboard'

function weekdayShortItalian(iso: string): string {
  return new Intl.DateTimeFormat('it-IT', { weekday: 'short', timeZone: 'UTC' }).format(new Date(`${iso}T00:00:00Z`)).replace('.', '')
}

// Compact, single-row version of the old vertical "Turno di oggi" tile --
// shift + the next-7-days strip side by side instead of stacked, since it
// now sits above everything else on the page rather than in a narrow
// sidebar column.
export function ShiftStrip({ dashboard }: { dashboard: HomeDashboardData }) {
  if (!dashboard.todayShift && dashboard.upcomingShifts.every((day) => !day.code)) return null
  return (
    <div className="shell-card home-shift-strip-tile">
      <div className="home-shift-strip-info">
        <div className="home-shift-strip-label"><Clock3 size={13} /> Turno di oggi</div>
        {dashboard.todayShift ? (
          <>
            <div className="home-shift-strip-value">
              {dashboard.todayShift.startsAt && dashboard.todayShift.endsAt
                ? `${dashboard.todayShift.startsAt.slice(0, 5)} – ${dashboard.todayShift.endsAt.slice(0, 5)}`
                : dashboard.todayShift.code}
            </div>
            {dashboard.todayShift.label ? <p className="home-shift-strip-sub">{dashboard.todayShift.label}</p> : null}
          </>
        ) : (
          <p className="home-shift-strip-sub">Nessun turno assegnato oggi.</p>
        )}
      </div>
      {dashboard.upcomingShifts.some((day) => day.code) ? (
        <div className="home-shift-strip-week">
          {dashboard.upcomingShifts.map((day, index) => (
            <div className="home-shift-strip-day" key={day.date}>
              <p className="d">{weekdayShortItalian(day.date)}</p>
              <div className={`home-shift-strip-chip${index === 0 ? ' today' : ''}`}>{day.code ?? '–'}</div>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  )
}
