import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { Button, Modal } from '@homisuite/ui'
import { Plus, X } from 'lucide-react'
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
  updateChecklistTemplate,
} from './api'
import type { ChecklistItem, ChecklistTemplate } from './types'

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
  const [newItemLabel, setNewItemLabel] = useState('')
  const [busy, setBusy] = useState(false)
  const [addTemplateOpen, setAddTemplateOpen] = useState(false)
  const [confirmDialog, confirm] = useConfirm()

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

  const selected = templates.find((t) => t.id === selectedId) ?? null
  const selectedItems = useMemo(
    () => items.filter((item) => item.template_id === selectedId).sort((a, b) => a.sort_order - b.sort_order),
    [items, selectedId],
  )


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

  async function addItem() {
    if (!selected || !newItemLabel.trim()) return
    setBusy(true)
    try {
      const nextOrder = selectedItems.length > 0 ? Math.max(...selectedItems.map((i) => i.sort_order)) + 1 : 0
      await createChecklistItem(supabase, propertyId, selected.id, newItemLabel.trim(), nextOrder)
      setNewItemLabel('')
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

  if (loading) return <p style={{ padding: 20, color: 'var(--muted)', fontSize: 13 }}>Caricamento…</p>

  return (
    <div className="shell-card">
      {error ? <div className="shell-alert error" role="alert" style={{ margin: 14 }}>{error}</div> : null}
      <div style={{ display: 'grid', gridTemplateColumns: '230px 1fr', minHeight: 320 }}>
        <div style={{ borderRight: '1px solid var(--line)', padding: 14 }}>
          {templates.map((template) => (
            <button
              key={template.id}
              type="button"
              onClick={() => setSelectedId(template.id)}
              style={{
                all: 'unset', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                width: '100%', padding: '9px 12px', borderRadius: 'var(--r-sm)', fontSize: 13, fontWeight: 600, marginBottom: 3,
                background: template.id === selectedId ? 'var(--accent-soft)' : 'transparent',
                color: template.id === selectedId ? 'var(--accent-text)' : 'var(--ink)',
              }}
            >
              <span>{template.name}</span>
              {template.is_default ? <span className="hk-pill status-cleaned">Default</span> : null}
            </button>
          ))}
          {canManage ? (
            <Button variant="secondary" size="sm" disabled={busy} onClick={() => setAddTemplateOpen(true)} style={{ width: '100%', justifyContent: 'center', marginTop: 10 }}>
              <Plus size={14} /> Nuova checklist
            </Button>
          ) : null}
        </div>
        <div style={{ padding: '18px 22px', display: 'flex', flexDirection: 'column', gap: 12 }}>
          {!selected ? (
            <p style={{ color: 'var(--muted)', fontSize: 13 }}>Nessuna checklist ancora. {canManage ? 'Creane una per iniziare.' : ''}</p>
          ) : (
            <>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <h2 style={{ fontSize: 15, margin: 0 }}>{selected.name}</h2>
                {canManage ? (
                  <div style={{ display: 'flex', gap: 8 }}>
                    {!selected.is_default ? <Button variant="secondary" size="sm" disabled={busy} onClick={() => void makeDefault(selected)}>Rendi predefinita</Button> : null}
                    <Button variant="ghost" size="sm" disabled={busy || selected.is_default} onClick={() => void removeTemplate(selected)}>Elimina</Button>
                  </div>
                ) : null}
              </div>
              <div>
                {selectedItems.map((item) => (
                  <div key={item.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 0', borderBottom: '1px solid var(--line)' }}>
                    <span style={{ flex: 1, fontSize: 13 }}>{item.label}</span>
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
                <div style={{ display: 'flex', gap: 8 }}>
                  <input
                    value={newItemLabel}
                    onChange={(e) => setNewItemLabel(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void addItem() } }}
                    placeholder="Nuova voce…"
                    maxLength={200}
                    style={{ flex: 1, border: '1px solid var(--line-strong)', borderRadius: 'var(--r-sm)', padding: '7px 10px', font: 'inherit', fontSize: 13, background: 'var(--surface)', color: 'var(--ink)' }}
                  />
                  <button type="button" className="dining-activity-btn" title="Aggiungi voce" aria-label="Aggiungi voce" disabled={busy || !newItemLabel.trim()} onClick={() => void addItem()}><Plus size={15} /></button>
                </div>
              ) : null}
            </>
          )}
        </div>
      </div>

      {addTemplateOpen ? (
        <TemplateModal
          propertyId={propertyId}
          onClose={() => setAddTemplateOpen(false)}
          onCreated={(id) => { setAddTemplateOpen(false); setSelectedId(id); void load() }}
        />
      ) : null}
      {confirmDialog}
    </div>
  )
}

function TemplateModal({ propertyId, onClose, onCreated }: {
  propertyId: string
  onClose: () => void
  onCreated: (id: string) => void
}) {
  const [name, setName] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!name.trim()) return
    setSubmitting(true)
    setError(null)
    try {
      const created = await createChecklistTemplate(supabase, propertyId, name.trim())
      onCreated(created.id)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Impossibile creare la checklist.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Modal open title="Nuova checklist" onClose={onClose} footer={(
      <>
        <Button variant="secondary" onClick={onClose}>Annulla</Button>
        <Button variant="primary" type="submit" form="hk-checklist-template-form" disabled={submitting || !name.trim()}>Crea checklist</Button>
      </>
    )}>
      <form className="modal-form" id="hk-checklist-template-form" onSubmit={submit}>
        {error ? <div className="shell-alert error" role="alert">{error}</div> : null}
        <label className="form-field"><span>Nome</span><input required autoFocus maxLength={160} value={name} onChange={(e) => setName(e.target.value)} placeholder="es. Economy" /></label>
      </form>
    </Modal>
  )
}
