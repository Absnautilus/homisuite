import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Plus, Star, Trash2, X } from 'lucide-react'
import { useConfirm } from '../../components/ConfirmDialog'
import { supabase } from '../../core/client'
import {
  createChecklistItem,
  createChecklistTemplate,
  deleteChecklistItem,
  deleteChecklistTemplate,
  listChecklistItems,
  listChecklistTemplates,
  subscribeToChecklistTemplates,
  updateChecklistItem,
  updateChecklistTemplate,
} from './api'
import { recurrenceLabel, type ChecklistItem, type ChecklistTemplate } from './types'

const RECURRENCE_OPTIONS = [1, 2, 3, 4, 7]

interface PuliziaCameraChecklistTabProps {
  propertyId: string
  canManage: boolean
}

export function PuliziaCameraChecklistTab({ propertyId, canManage }: PuliziaCameraChecklistTabProps) {
  const [templates, setTemplates] = useState<ChecklistTemplate[]>([])
  const [items, setItems] = useState<ChecklistItem[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [creatingTemplate, setCreatingTemplate] = useState(false)
  const [newTemplateName, setNewTemplateName] = useState('')
  const [addingItem, setAddingItem] = useState(false)
  const [newItemLabel, setNewItemLabel] = useState('')
  const [confirmDialog, confirm] = useConfirm()
  const newTemplateInputRef = useRef<HTMLInputElement>(null)
  const newItemInputRef = useRef<HTMLInputElement>(null)

  const load = useCallback(async () => {
    try {
      setError(null)
      const [nextTemplates, nextItems] = await Promise.all([
        listChecklistTemplates(supabase, propertyId),
        listChecklistItems(supabase, propertyId),
      ])
      setTemplates(nextTemplates)
      setItems(nextItems)
      setSelectedId((current) => current && nextTemplates.some((t) => t.id === current) ? current : (nextTemplates[0]?.id ?? null))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Impossibile caricare le checklist.')
    } finally {
      setLoading(false)
    }
  }, [propertyId])

  useEffect(() => { void load() }, [load])
  useEffect(() => subscribeToChecklistTemplates(supabase, propertyId, () => void load()), [propertyId, load])
  useEffect(() => { if (creatingTemplate) newTemplateInputRef.current?.focus() }, [creatingTemplate])
  useEffect(() => { if (addingItem) newItemInputRef.current?.focus() }, [addingItem])

  const selected = templates.find((t) => t.id === selectedId) ?? null
  const selectedItems = useMemo(
    () => items.filter((item) => item.template_id === selectedId).sort((a, b) => a.sort_order - b.sort_order),
    [items, selectedId],
  )

  function startCreateTemplate() {
    setSelectedId(null)
    setNewTemplateName('')
    setCreatingTemplate(true)
  }

  async function confirmCreateTemplate() {
    if (!newTemplateName.trim()) { setCreatingTemplate(false); return }
    setBusy(true)
    try {
      const created = await createChecklistTemplate(supabase, propertyId, newTemplateName.trim())
      await load()
      setSelectedId(created.id)
      setCreatingTemplate(false)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Impossibile creare la checklist.')
    } finally {
      setBusy(false)
    }
  }

  async function makeDefault(template: ChecklistTemplate) {
    setBusy(true)
    try {
      await updateChecklistTemplate(supabase, template.id, { is_default: true })
      await load()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Impossibile impostare la checklist predefinita.')
    } finally {
      setBusy(false)
    }
  }

  async function removeTemplate(template: ChecklistTemplate) {
    const confirmed = await confirm({
      title: 'Eliminare la checklist?',
      description: `"${template.name}" verrà eliminata, insieme alle sue voci.`,
      confirmLabel: 'Elimina',
    })
    if (!confirmed) return
    setBusy(true)
    try {
      await deleteChecklistTemplate(supabase, template.id)
      await load()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Impossibile eliminare la checklist.')
    } finally {
      setBusy(false)
    }
  }

  async function confirmAddItem() {
    if (!selected || !newItemLabel.trim()) { setAddingItem(false); return }
    setBusy(true)
    try {
      const nextOrder = selectedItems.length > 0 ? Math.max(...selectedItems.map((i) => i.sort_order)) + 1 : 0
      await createChecklistItem(supabase, propertyId, selected.id, newItemLabel.trim(), nextOrder)
      setNewItemLabel('')
      setAddingItem(false)
      await load()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Impossibile aggiungere la voce.')
    } finally {
      setBusy(false)
    }
  }

  async function removeItem(item: ChecklistItem) {
    setBusy(true)
    try {
      await deleteChecklistItem(supabase, item.id)
      await load()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Impossibile rimuovere la voce.')
    } finally {
      setBusy(false)
    }
  }

  async function changeRecurrence(item: ChecklistItem, everyDays: number) {
    setBusy(true)
    try {
      await updateChecklistItem(supabase, item.id, { recurrence_every_days: everyDays })
      await load()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Impossibile aggiornare la ricorrenza.')
    } finally {
      setBusy(false)
    }
  }

  if (loading) return <p style={{ padding: 20, color: 'var(--muted)', fontSize: 13 }}>Caricamento…</p>

  return (
    <div className="shell-card">
      {error ? <div className="shell-alert error" role="alert" style={{ margin: 14 }}>{error}</div> : null}
      <div style={{ display: 'grid', gridTemplateColumns: '230px 1fr', minHeight: 320 }}>
        <div style={{ borderRight: '1px solid var(--line)', padding: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
            <span style={{ fontSize: 11, fontWeight: 700, letterSpacing: '.03em', textTransform: 'uppercase', color: 'var(--muted)' }}>Checklist</span>
            {canManage ? (
              <button type="button" className="dining-activity-btn" title="Nuova checklist" aria-label="Nuova checklist" disabled={busy} onClick={startCreateTemplate}><Plus size={15} /></button>
            ) : null}
          </div>
          {templates.map((template) => (
            <button
              key={template.id}
              type="button"
              onClick={() => { setCreatingTemplate(false); setSelectedId(template.id) }}
              style={{
                all: 'unset', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 6, minWidth: 0,
                width: '100%', padding: '9px 12px', borderRadius: 'var(--r-sm)', fontSize: 13, fontWeight: 600, marginBottom: 3,
                background: template.id === selectedId ? 'var(--accent-soft)' : 'transparent',
                color: template.id === selectedId ? 'var(--accent-text)' : 'var(--ink)',
              }}
            >
              <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{template.name}</span>
              {template.is_default ? <Star size={13} style={{ flexShrink: 0 }} fill="currentColor" /> : null}
            </button>
          ))}
        </div>
        <div style={{ padding: '18px 22px', display: 'flex', flexDirection: 'column', gap: 12 }}>
          {creatingTemplate ? (
            <>
              <span style={{ fontSize: 11, fontWeight: 700, letterSpacing: '.03em', textTransform: 'uppercase', color: 'var(--muted)' }}>Nuova checklist</span>
              <div style={{ display: 'flex', gap: 8 }}>
                <input
                  ref={newTemplateInputRef}
                  value={newTemplateName}
                  onChange={(e) => setNewTemplateName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') { e.preventDefault(); void confirmCreateTemplate() }
                    if (e.key === 'Escape') { e.preventDefault(); setCreatingTemplate(false) }
                  }}
                  placeholder="Nome della checklist…"
                  maxLength={160}
                  style={{ flex: 1, border: '1px solid var(--line-strong)', borderRadius: 'var(--r-sm)', padding: '7px 10px', font: 'inherit', fontSize: 13, background: 'var(--surface)', color: 'var(--ink)' }}
                />
                <button type="button" className="dining-activity-btn" title="Crea checklist" aria-label="Crea checklist" disabled={busy || !newTemplateName.trim()} onClick={() => void confirmCreateTemplate()}><Plus size={15} /></button>
                <button type="button" className="dining-activity-btn" title="Annulla" aria-label="Annulla" disabled={busy} onClick={() => setCreatingTemplate(false)}><X size={15} /></button>
              </div>
            </>
          ) : !selected ? (
            <p style={{ color: 'var(--muted)', fontSize: 13 }}>Nessuna checklist ancora. {canManage ? 'Creane una con il "+".' : ''}</p>
          ) : (
            <>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <h2 style={{ fontSize: 15, margin: 0, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{selected.name}</h2>
                {canManage ? (
                  <div style={{ display: 'flex', gap: 4, flexShrink: 0 }}>
                    {!selected.is_default ? (
                      <button type="button" className="dining-activity-btn" title="Rendi predefinita" aria-label="Rendi predefinita" disabled={busy} onClick={() => void makeDefault(selected)}><Star size={15} /></button>
                    ) : null}
                    <button type="button" className="dining-activity-btn" title="Elimina checklist" aria-label="Elimina checklist" disabled={busy || selected.is_default} onClick={() => void removeTemplate(selected)}><Trash2 size={15} /></button>
                  </div>
                ) : null}
              </div>
              <div>
                <p style={{ color: 'var(--muted)', fontSize: 11.5, margin: '0 0 6px' }}>
                  La ricorrenza vale solo per le camere in fermata (ospite che resta) -- una partenza riceve sempre la pulizia completa.
                </p>
                {selectedItems.map((item) => (
                  <div key={item.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 0', borderBottom: '1px solid var(--line)' }}>
                    <span style={{ flex: 1, fontSize: 13 }}>{item.label}</span>
                    {canManage ? (
                      <select
                        aria-label={`Ricorrenza per ${item.label}`}
                        value={item.recurrence_every_days}
                        disabled={busy}
                        onChange={(e) => void changeRecurrence(item, Number(e.target.value))}
                        style={{ border: '1px solid var(--line-strong)', borderRadius: 'var(--r-sm)', padding: '5px 8px', font: 'inherit', fontSize: 12, background: 'var(--surface)', color: 'var(--ink)' }}
                      >
                        {RECURRENCE_OPTIONS.map((n) => <option key={n} value={n}>{recurrenceLabel(n)}</option>)}
                      </select>
                    ) : (
                      <span style={{ fontSize: 11.5, color: 'var(--muted)' }}>{recurrenceLabel(item.recurrence_every_days)}</span>
                    )}
                    {canManage ? (
                      <button type="button" disabled={busy} onClick={() => void removeItem(item)} style={{ all: 'unset', cursor: 'pointer', color: 'var(--muted)', padding: 4 }}>
                        <X size={14} />
                      </button>
                    ) : null}
                  </div>
                ))}
                {selectedItems.length === 0 ? <p style={{ color: 'var(--muted)', fontSize: 12.5 }}>Nessuna voce. Aggiungine una sotto.</p> : null}
              </div>
              {canManage ? (
                addingItem ? (
                  <div style={{ display: 'flex', gap: 8 }}>
                    <input
                      ref={newItemInputRef}
                      value={newItemLabel}
                      onChange={(e) => setNewItemLabel(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') { e.preventDefault(); void confirmAddItem() }
                        if (e.key === 'Escape') { e.preventDefault(); setAddingItem(false); setNewItemLabel('') }
                      }}
                      placeholder="Nuova voce…"
                      maxLength={200}
                      style={{ flex: 1, border: '1px solid var(--line-strong)', borderRadius: 'var(--r-sm)', padding: '7px 10px', font: 'inherit', fontSize: 13, background: 'var(--surface)', color: 'var(--ink)' }}
                    />
                    <button type="button" className="dining-activity-btn" title="Aggiungi voce" aria-label="Aggiungi voce" disabled={busy || !newItemLabel.trim()} onClick={() => void confirmAddItem()}><Plus size={15} /></button>
                  </div>
                ) : (
                  <button type="button" className="dining-activity-btn" title="Aggiungi voce" aria-label="Aggiungi voce" onClick={() => setAddingItem(true)}><Plus size={15} /></button>
                )
              ) : null}
            </>
          )}
        </div>
      </div>
      {confirmDialog}
    </div>
  )
}
