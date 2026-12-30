import { useEffect, useState } from 'react'
import { ArrowRight, Siren } from 'lucide-react'
import { Button } from '@homisuite/ui'
import { supabase } from '../../core/client'
import { useModuleRuntime } from '../../core/ModuleRuntimeContext'
import { Select } from '../../components/Select'
import { PageState } from '../../components/PageState'
import { createIncident, listIncidents, setIncidentStatus, subscribeToIncidents } from './api'
import { INCIDENT_STATUS_ORDER } from './types'
import type { Incident, IncidentCategory, IncidentSeverity, RealHandoverDepartment } from './types'

const CATEGORY_LABEL: Record<IncidentCategory, string> = { camera: 'Camera', servizio: 'Servizio', struttura: 'Struttura', ospite: 'Ospite', altro: 'Altro' }
const SEVERITY_LABEL: Record<IncidentSeverity, string> = { bassa: 'Bassa', media: 'Media', alta: 'Alta', critica: 'Critica' }
const DEPARTMENT_LABEL: Record<RealHandoverDepartment, string> = { reception: 'Reception', housekeeping: 'Housekeeping', maintenance: 'Manutenzione', porter: 'Portineria' }
const STATUS_LABEL: Record<string, string> = {
  registrato: 'Registrato', classificato: 'Classificato', assegnato: 'Assegnato', in_carico: 'In carico',
  risolto: 'Risolto', verificato: 'Verificato', chiuso: 'Chiuso',
}

function nextStatus(status: string): string | null {
  const index = INCIDENT_STATUS_ORDER.indexOf(status as typeof INCIDENT_STATUS_ORDER[number])
  if (index < 0 || index >= INCIDENT_STATUS_ORDER.length - 1) return null
  return INCIDENT_STATUS_ORDER[index + 1]
}

export function IncidentsTab({ propertyId, canManage }: { propertyId: string; canManage: boolean }) {
  const runtime = useModuleRuntime()
  const [incidents, setIncidents] = useState<Incident[]>([])
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading')
  const [error, setError] = useState<string | null>(null)

  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [category, setCategory] = useState<IncidentCategory>('altro')
  const [severity, setSeverity] = useState<IncidentSeverity>('media')
  const [department, setDepartment] = useState<RealHandoverDepartment>('reception')
  const [roomNumber, setRoomNumber] = useState('')
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  async function reload() {
    try {
      setIncidents(await listIncidents(supabase, propertyId))
      setState('ready')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
      setState('error')
    }
  }

  useEffect(() => {
    void reload()
    const unsubscribe = subscribeToIncidents(supabase, propertyId, () => void reload())
    return unsubscribe
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [propertyId])

  async function submit() {
    if (!title.trim()) return
    setSaving(true)
    setFormError(null)
    try {
      await createIncident(supabase, propertyId, runtime.profile?.id ?? null, {
        title: title.trim(), description: description.trim() || null, category, severity, department, room_number: roomNumber.trim() || null,
      })
      setTitle('')
      setDescription('')
      setRoomNumber('')
    } catch (cause) {
      setFormError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setSaving(false)
    }
  }

  async function advance(incident: Incident) {
    const next = nextStatus(incident.status)
    if (!next) return
    try {
      await setIncidentStatus(supabase, incident.id, next as Incident['status'], next === 'risolto' ? 'Risolto da Reception' : undefined)
    } catch (cause) {
      setFormError(cause instanceof Error ? cause.message : String(cause))
    }
  }

  if (state === 'loading') return <PageState kind="loading" title="Caricamento segnalazioni…" />
  if (state === 'error') return <PageState kind="error" title="Impossibile caricare le segnalazioni." description={error ?? undefined} />

  return (
    <div className="page-stack">
      {canManage ? (
        <section className="shell-card" style={{ padding: 16 }}>
          <h2 style={{ marginTop: 0 }}>Nuova segnalazione</h2>
          <div className="modal-form">
            <label className="form-field"><span>Titolo</span>
              <input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={160} placeholder="Es. Perdita d'acqua bagno camera 310" />
            </label>
            <label className="form-field"><span>Descrizione</span>
              <textarea value={description} onChange={(event) => setDescription(event.target.value)} rows={2} />
            </label>
            <label className="form-field"><span>Categoria</span>
              <Select id="incident-category" name="category" value={category} onChange={(value) => setCategory(value as IncidentCategory)}>
                {Object.entries(CATEGORY_LABEL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </Select>
            </label>
            <label className="form-field"><span>Gravità</span>
              <Select id="incident-severity" name="severity" value={severity} onChange={(value) => setSeverity(value as IncidentSeverity)}>
                {Object.entries(SEVERITY_LABEL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </Select>
            </label>
            <label className="form-field"><span>Reparto competente</span>
              <Select id="incident-department" name="department" value={department} onChange={(value) => setDepartment(value as RealHandoverDepartment)}>
                {Object.entries(DEPARTMENT_LABEL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </Select>
            </label>
            <label className="form-field"><span>Camera (opzionale)</span>
              <input value={roomNumber} onChange={(event) => setRoomNumber(event.target.value)} placeholder="Es. 310" />
            </label>
          </div>
          {formError ? <p className="shell-alert error" role="alert" style={{ marginTop: 10 }}>{formError}</p> : null}
          <Button onClick={() => void submit()} disabled={saving || !title.trim()} style={{ marginTop: 10 }}>
            {saving ? 'Salvataggio…' : 'Registra segnalazione'}
          </Button>
        </section>
      ) : null}

      <section className="shell-card" style={{ padding: 16 }}>
        <h2 style={{ marginTop: 0 }}>Segnalazioni</h2>
        {incidents.length === 0 ? (
          <p className="muted">Nessuna segnalazione registrata.</p>
        ) : (
          <ul className="handover-list">
            {incidents.map((incident) => {
              const next = nextStatus(incident.status)
              return (
                <li key={incident.id} className={`handover-item status-${incident.status === 'chiuso' ? 'resolved' : 'open'} priority-${incident.severity === 'critica' || incident.severity === 'alta' ? 'alta' : 'media'}`}>
                  <div className="handover-item-icon"><Siren size={15} /></div>
                  <div className="handover-item-body">
                    <p className="handover-item-title">{incident.title}</p>
                    {incident.description ? <p className="handover-item-detail">{incident.description}</p> : null}
                    <p className="handover-item-meta">
                      {CATEGORY_LABEL[incident.category]} · {DEPARTMENT_LABEL[incident.department]} · Gravità {SEVERITY_LABEL[incident.severity].toLowerCase()}
                      {incident.room_number ? ` · Camera ${incident.room_number}` : ''} · {STATUS_LABEL[incident.status]}
                    </p>
                  </div>
                  {canManage && next ? (
                    <div className="handover-item-actions">
                      <Button variant="ghost" onClick={() => void advance(incident)} title={`Avanza a ${STATUS_LABEL[next]}`}>
                        {STATUS_LABEL[next]} <ArrowRight size={13} />
                      </Button>
                    </div>
                  ) : null}
                </li>
              )
            })}
          </ul>
        )}
      </section>
    </div>
  )
}
