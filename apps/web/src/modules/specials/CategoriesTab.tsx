import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Button, Modal, useUndo } from '@homisuite/ui'
import { Gift, Pencil, Plus } from 'lucide-react'
import { useConfirm } from '../../components/ConfirmDialog'
import { Switch } from '../../components/Switch'
import { supabase } from '../../core/client'
import { createCategory, deleteCategory, listCategories, restoreCategory, subscribeToCategories, updateCategory } from './api'
import type { SpecialCategory } from './types'
import { readableSpecialsError } from './readableSpecialsError'

interface CategoriesTabProps {
  hotelId: string
  canManage: boolean
}

export function CategoriesTab({ hotelId, canManage }: CategoriesTabProps) {
  const [categories, setCategories] = useState<SpecialCategory[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [editing, setEditing] = useState<SpecialCategory | 'new' | null>(null)
  const [confirmDialog, confirm] = useConfirm()
  const pushUndo = useUndo()

  const load = useCallback(async () => {
    try {
      setError(null)
      setCategories(await listCategories(supabase, hotelId))
    } catch (cause) {
      setError(readableSpecialsError(cause))
    } finally {
      setLoading(false)
    }
  }, [hotelId])

  useEffect(() => { void load() }, [load])

  useEffect(() => {
    return subscribeToCategories(supabase, hotelId, () => void load())
  }, [hotelId, load])

  async function toggleActive(category: SpecialCategory) {
    const wasActive = category.active
    setCategories((current) => current.map((c) => c.id === category.id ? { ...c, active: !c.active } : c))
    try {
      await updateCategory(supabase, category.id, { active: !wasActive })
      pushUndo({
        message: `"${category.name}" ${wasActive ? 'nascosta' : 'resa visibile'}.`,
        undo: async () => {
          await updateCategory(supabase, category.id, { active: wasActive })
          await load()
        },
      })
    } catch (cause) {
      setError(readableSpecialsError(cause))
      await load()
    }
  }

  async function setPriority(category: SpecialCategory, value: number) {
    const previous = category.sort_order
    setCategories((current) => current.map((c) => c.id === category.id ? { ...c, sort_order: value } : c))
    try {
      await updateCategory(supabase, category.id, { sort_order: value })
      pushUndo({
        message: `Priorità di "${category.name}" aggiornata.`,
        undo: async () => {
          await updateCategory(supabase, category.id, { sort_order: previous })
          await load()
        },
      })
    } catch (cause) {
      setError(readableSpecialsError(cause))
      await load()
    }
  }

  async function onDelete(category: SpecialCategory) {
    const confirmed = await confirm({
      title: 'Eliminare la categoria?',
      description: `"${category.name}" verrà rimossa. I prodotti collegati non saranno eliminati.`,
      confirmLabel: 'Elimina',
    })
    if (!confirmed) return
    try {
      await deleteCategory(supabase, category.id)
      await load()
      pushUndo({
        message: `Categoria "${category.name}" eliminata.`,
        undo: async () => {
          await restoreCategory(supabase, category)
          await load()
        },
      })
    } catch (cause) {
      setError(readableSpecialsError(cause))
    }
  }

  return (
    <section className="shell-card">
      <div className="section-heading split">
        <div><h2>Categorie Specials</h2><p>Personalizza le categorie con cui organizzare il catalogo.</p></div>
        {canManage ? <button className="secondary-action" type="button" onClick={() => setEditing('new')}><Plus size={16} /> Nuova categoria</button> : null}
      </div>
      {error ? <div className="shell-alert error" role="alert">{error}</div> : null}
      <div>
        {categories.length > 0 ? (
          <div className="dining-cat-row dining-cat-head">
            <span /><span /><span>Visibile</span><span>Priorità</span>
          </div>
        ) : null}
        {categories.map((category) => (
          <div className="dining-cat-row" key={category.id} onClick={() => canManage && setEditing(category)}>
            <div className="dining-rest-thumb"><Gift size={16} /></div>
            <div className="dining-rest-main">
              <strong>{category.name}{canManage ? <Pencil size={12} aria-hidden="true" /> : null}</strong>
            </div>
            <div className="dining-switch-cell" onClick={canManage ? (event) => event.stopPropagation() : undefined}>
              <Switch checked={category.active} onChange={() => void toggleActive(category)} aria-label={`Visibile — ${category.name}`} disabled={!canManage} />
            </div>
            {canManage ? (
              <input
                type="number"
                className="dining-priority-input"
                value={category.sort_order}
                onClick={(event) => event.stopPropagation()}
                onChange={(e) => void setPriority(category, Number(e.target.value))}
                aria-label={`Priorità — ${category.name}`}
              />
            ) : <span />}
          </div>
        ))}
        {!loading && categories.length === 0 ? <p className="muted dining-empty-hint">Nessuna categoria creata.</p> : null}
      </div>
      <CategoryModal
        category={editing}
        onClose={() => setEditing(null)}
        onSaved={async () => { setEditing(null); await load() }}
        onDelete={onDelete}
        hotelId={hotelId}
      />
      {confirmDialog}
    </section>
  )
}

function CategoryModal({ category, hotelId, onClose, onSaved, onDelete }: {
  category: SpecialCategory | 'new' | null
  hotelId: string
  onClose: () => void
  onSaved: () => Promise<void>
  onDelete: (category: SpecialCategory) => Promise<void>
}) {
  const pushUndo = useUndo()
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const existing = category && category !== 'new' ? category : null

  useEffect(() => {
    if (!category) return
    setSaving(false)
    setError(null)
  }, [category])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSaving(true)
    setError(null)
    try {
      const name = String(new FormData(event.currentTarget).get('name'))
      if (existing) {
        const previousName = existing.name
        await updateCategory(supabase, existing.id, { name })
        pushUndo({
          message: 'Nome categoria aggiornato.',
          undo: async () => {
            await updateCategory(supabase, existing.id, { name: previousName })
            await onSaved()
          },
        })
      } else {
        await createCategory(supabase, hotelId, name)
      }
      await onSaved()
    } catch (cause) {
      setError(readableSpecialsError(cause))
      setSaving(false)
    }
  }

  return (
    <Modal
      open={Boolean(category)}
      title={existing ? 'Modifica categoria' : 'Nuova categoria'}
      onClose={onClose}
      dismissible={false}
      footer={(
        <>
          {existing ? <Button variant="danger" className="push-left" onClick={() => void onDelete(existing)} disabled={saving}>Elimina</Button> : null}
          <Button variant="secondary" onClick={onClose}>Annulla</Button>
          <Button variant="primary" type="submit" form="special-category-form" disabled={saving}>{saving ? 'Salvataggio…' : 'Salva'}</Button>
        </>
      )}
    >
      <form className="modal-form" id="special-category-form" onSubmit={submit}>
        <label className="form-field"><span>Nome categoria</span><input name="name" required minLength={1} maxLength={80} defaultValue={existing?.name ?? ''} /></label>
        {error ? <p className="form-error" role="alert">{error}</p> : null}
      </form>
    </Modal>
  )
}
