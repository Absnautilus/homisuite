import { useEffect, useState } from 'react'
import { DoorOpen, LogIn, LogOut, Users } from 'lucide-react'
import { supabase } from '../../core/client'
import { Select } from '../../components/Select'
import { useTodayOperations } from '../../pages/useTodayOperations'
import { ShiftStrip } from '../../pages/home/ShiftStrip'
import { ServicesTable } from '../../pages/home/ServicesTable'
import { TodoList } from '../../pages/home/TodoList'
import { loadFrontDeskSummary, loadRoomReadiness, type FrontDeskSummary, type RoomReadinessCounts } from './receptionAggregation'
import type { HomeTodoGroup, HomeTodoItem } from '../../pages/homeAggregation'

// Reception's "Oggi": the same cross-module picture Home shows (Servizi
// di oggi/Da fare oggi/Turno, via useTodayOperations -- see its own
// comment for why this isn't re-queried a second time here) plus two
// front-desk-specific panels Home doesn't need: arrivals/departures/
// in-house, and today's room-readiness snapshot.
export function TodayTab({ propertyId }: { propertyId: string }) {
  const {
    dashboard, services, todoGroups, homeError, pendingKey, errorByGroup,
    activeTaxiCompanies, handleAction, handleAssignTaxi, todoCount,
  } = useTodayOperations()

  const [summary, setSummary] = useState<FrontDeskSummary | null>(null)
  const [readiness, setReadiness] = useState<RoomReadinessCounts | null>(null)

  useEffect(() => {
    let cancelled = false
    loadFrontDeskSummary(supabase, propertyId)
      .then((result) => { if (!cancelled) setSummary(result) })
      .catch(() => { if (!cancelled) setSummary(null) })
    loadRoomReadiness(supabase, propertyId)
      .then((result) => { if (!cancelled) setReadiness(result) })
      .catch(() => { if (!cancelled) setReadiness(null) })
    return () => { cancelled = true }
  }, [propertyId])

  const renderAssignPicker = (group: HomeTodoGroup, item: HomeTodoItem) => {
    if (group.actionKind !== 'assign_transfer_taxi') return null
    return (
      <Select
        id={`reception-assign-taxi-${item.id}`}
        name="assign_taxi"
        value=""
        onChange={(value) => void handleAssignTaxi(group, item, value)}
        disabled={pendingKey === `${group.key}:${item.id}`}
      >
        <option value="">Assegna…</option>
        {activeTaxiCompanies.map((company) => <option key={company.id} value={company.id}>{company.name}</option>)}
      </Select>
    )
  }

  return (
    <div className="page-stack">
      {summary ? (
        <div className="shell-card reception-summary">
          <div className="reception-summary-tile">
            <LogIn size={16} />
            <div>
              <p className="value">{summary.arrivalsToday}</p>
              <p className="label">Arrivi oggi</p>
            </div>
          </div>
          <div className="reception-summary-tile">
            <LogOut size={16} />
            <div>
              <p className="value">{summary.departuresToday}</p>
              <p className="label">Partenze oggi</p>
            </div>
          </div>
          <div className="reception-summary-tile">
            <Users size={16} />
            <div>
              <p className="value">{summary.inHouse}</p>
              <p className="label">In casa</p>
            </div>
          </div>
          {readiness ? (
            <div className="reception-summary-tile">
              <DoorOpen size={16} />
              <div>
                <p className="value">{readiness.cleaned + readiness.inspected}/{readiness.total}</p>
                <p className="label">Camere pronte</p>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {homeError ? <div className="shell-alert error" role="alert">{homeError}</div> : null}

      {dashboard ? <ShiftStrip dashboard={dashboard} /> : null}

      <div style={{ marginTop: summary || dashboard ? 16 : 0 }}>
        <ServicesTable items={services} />
      </div>

      <div className="shell-card home-todo-card" style={{ marginTop: 16 }}>
        <div className="home-todo-head">
          <h2>Da fare oggi</h2>
          <span className="count">{todoCount}</span>
        </div>
        <TodoList
          groups={todoGroups}
          pendingKey={pendingKey}
          errorByGroup={errorByGroup}
          onAction={(group, item) => void handleAction(group, item)}
          renderCustomAction={renderAssignPicker}
        />
      </div>
    </div>
  )
}
