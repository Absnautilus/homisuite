import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Button, Modal, useUndo } from '@homisuite/ui'
import { Gift, Plus, Search, Settings2, Trash2 } from 'lucide-react'
import { FullscreenableCard } from '../../components/FullscreenableCard'
import { Select } from '../../components/Select'
import { Switch } from '../../components/Switch'
import { useConfirm } from '../../components/ConfirmDialog'
import { supabase } from '../../core/client'
import { createSpecial, deleteSpecial, listCategories, listSpecials, restoreSpecial, subscribeToCategories, subscribeToSpecials, updateSpecial } from './api'
import type { Special, SpecialCategory } from './types'
import { readableSpecialsError } from './readableSpecialsError'
import { SpecialManagementSlideOver } from './SpecialManagementSlideOver'

interface SpecialsTabProps {
  hotelId: string
  canManage: boolean
}

export function SpecialsTab({ hotelId, canManage }: SpecialsTabProps) {
  const [specials, setSpecials] = useState<Special[]>([])
  const [categories, setCategories] = useState<SpecialCategory[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const [managing, setManaging] = useState<Special | null>(null)
  const [search, setSearch] = useState('')
  const [confirmDialog, confirm] = useConfirm()
  const pushUndo = useUndo()

  const load = useCallback(async () => {
    try {
      setError(null)
      const [nextSpecials, nextCategories] = await Promise.all([
        listSpecials(supabase, hotelId),
        listCategories(supabase, hotelId),
      ])
      setSpecials(nextSpecials)
      setCategories(nextCategories)
    } catch (cause) {
      setError(readableSpecialsError(cause))
    } finally {
      setLoading(false)
    }
  }, [hotelId])

  useEffect(() => { void load() }, [load])

  useEffect(() => {
    const unsubscribeSpecials = subscribeToSpecials(supabase, hotelId, () => void load())
    const unsubscribeCategories = subscribeToCategories(supabase, hotelId, () => void load())
    return () => {
      unsubscribeSpecials()
      unsubscribeCategories()
    }
  }, [hotelId, load])

  async function toggleActive(special: Special) {
    const wasActive = special.active
    setSpecials((current) => current.map((s) => s.id === special.id ? { ...s, active: !s.active } : s))
    try {
      await updateSpecial(supabase, special.id, { active: !wasActive })
      pushUndo({
        message: `"${special.name}" ${wasActive ? 'nascosto' : 'reso visibile'}.`,
        undo: async () => {
          await updateSpecial(supabase, special.id, { active: wasActive })
          await load()
        },
      })
    } catch (cause) {
      setError(readableSpecialsError(cause))
      await load()
    }
  }

  async function onDelete(special: Special) {
    const confirmed = await confirm({
      title: 'Eliminare il prodotto?',
      description: `"${special.name}" verrà rimosso dal catalogo. Gli ordini già fatti non saranno eliminati.`,
      confirmLabel: 'Elimina',
    })
    if (!confirmed) return
    try {
      await deleteSpecial(supabase, special.id)
      setManaging(null)
      await load()
      pushUndo({
        message: `"${special.name}" eliminato.`,
        undo: async () => {
          await restoreSpecial(supabase, special)
          await load()
        },
      })
    } catch (cause) {
      setError(readableSpecialsError(cause))
    }
  }

  const categoryName = (id: string) => categories.find((c) => c.id === id)?.name ?? '—'
  const q = search.trim().toLowerCase()
  const visible = specials.filter((s) => !q || s.name.toLowerCase().includes(q) || categoryName(s.category_id).toLowerCase().includes(q))

  return (
    <>
    <FullscreenableCard label="Prodotti">
      <div className="section-heading split">
        <div><h2>Prodotti</h2><p>Oggetti e servizi ordinabili per la camera (torta, fiori, petali di rosa…).</p></div>
        {canManage && categories.length > 0 ? <button className="secondary-action" type="button" onClick={() => setCreating(true)}><Plus size={16} /> Nuovo prodotto</button> : null}
      </div>
      {error ? <div className="shell-alert error" role="alert">{error}</div> : null}
      {canManage && categories.length === 0 && !loading ? (
        <p className="muted dining-empty-hint">Crea prima una categoria dal tab "Categorie" per poter aggiungere un prodotto.</p>
      ) : null}
      <div className="dining-grid-toolbar" style={{ padding: '0 20px 14px' }}>
        <div className="dining-search-box">
          <Search size={15} />
          <input type="search" placeholder="Cerca prodotto, categoria…" value={search} onChange={(event) => setSearch(event.target.value)} />
        </div>
      </div>
      <div>
        {visible.map((special) => (
          <div className="dining-cat-row" key={special.id} onClick={() => canManage && setManaging(special)}>
            {special.image_url
              ? <img className="dining-rest-thumb" src={special.image_url} alt="" />
              : <div className="dining-rest-thumb"><Gift size={16} /></div>}
            <div className="dining-rest-main">
              <strong>{special.name}</strong>
              <span className="muted" style={{ fontSize: 12 }}>
                {categoryName(special.category_id)}
                {special.allows_quantity ? ' · quantità variabile' : ''}
                {special.price != null ? ` · € ${special.price.toLocaleString('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : ''}
              </span>
            </div>
            <div className="dining-switch-cell" onClick={canManage ? (event) => event.stopPropagation() : undefined}>
              <Switch checked={special.active} onChange={() => void toggleActive(special)} aria-label={`Visibile — ${special.name}`} disabled={!canManage} />
            </div>
            {canManage ? (
              <div style={{ display: 'flex', gap: 6 }} onClick={(event) => event.stopPropagation()}>
                <button type="button" className="dining-activity-btn" title="Gestisci" aria-label={`Gestisci ${special.name}`} onClick={() => setManaging(special)}><Settings2 size={16} /></button>
                <button type="button" className="dining-activity-btn" title="Elimina" aria-label={`Elimina ${special.name}`} onClick={() => void onDelete(special)}><Trash2 size={16} /></button>
              </div>
            ) : <span />}
          </div>
        ))}
        {!loading && visible.length === 0 ? <p className="muted dining-empty-hint">Nessun prodotto trovato.</p> : null}
      </div>
    </FullscreenableCard>

      <CreateSpecialModal
        open={creating}
        categories={categories}
        hotelId={hotelId}
        onClose={() => setCreating(false)}
        onSaved={async (special) => { setCreating(false); await load(); setManaging(special) }}
      />
      <SpecialManagementSlideOver
        special={managing}
        categories={categories}
        hotelId={hotelId}
        onClose={() => setManaging(null)}
        onSaved={async () => { await load() }}
      />
      {confirmDialog}
    </>
  )
}

function CreateSpecialModal({ open, categories, hotelId, onClose, onSaved }: {
  open: boolean
  categories: SpecialCategory[]
  hotelId: string
  onClose: () => void
  onSaved: (special: Special) => Promise<void>
}) {
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [categoryId, setCategoryId] = useState('')

  useEffect(() => {
    if (open) {
      setSaving(false)
      setError(null)
      setName('')
      setCategoryId(categories[0]?.id ?? '')
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!name.trim() || !categoryId) return
    setSaving(true)
    setError(null)
    try {
      const special = await createSpecial(supabase, hotelId, {
        category_id: categoryId,
        name: name.trim(),
        description: null,
        allows_quantity: false,
      })
      await onSaved(special)
    } catch (cause) {
      setError(readableSpecialsError(cause))
      setSaving(false)
    }
  }

  return (
    <Modal
      open={open}
      title="Nuovo prodotto"
      onClose={onClose}
      dismissible={false}
      footer={(
        <>
          <Button variant="secondary" onClick={onClose}>Annulla</Button>
          <Button variant="primary" type="submit" form="special-create-form" disabled={saving}>{saving ? 'Creazione…' : 'Crea'}</Button>
        </>
      )}
    >
      <form className="modal-form" id="special-create-form" onSubmit={submit}>
        <label className="form-field"><span>Nome</span><input required minLength={1} maxLength={120} value={name} onChange={(e) => setName(e.target.value)} /></label>
        <label className="form-field"><span>Categoria</span>
          <Select id="new-special-category" name="category_id" value={categoryId} onChange={setCategoryId}>
            {categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
          </Select>
        </label>
        {error ? <p className="form-error" role="alert">{error}</p> : null}
        <p className="muted">Potrai aggiungere descrizione e abilitare la quantità variabile dopo la creazione.</p>
      </form>
    </Modal>
  )
}
