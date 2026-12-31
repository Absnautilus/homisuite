import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Button, Modal, useUndo, VariantEditor, type Variant } from '@homisuite/ui'
import { Compass, Plus, Search, Settings2, Trash2 } from 'lucide-react'
import { FullscreenableCard } from '../../components/FullscreenableCard'
import { Select } from '../../components/Select'
import { Switch } from '../../components/Switch'
import { useConfirm } from '../../components/ConfirmDialog'
import { supabase } from '../../core/client'
import { createExperience, deleteExperience, listCategories, listExperiences, restoreExperience, subscribeToCategories, subscribeToExperiences, updateExperience } from './api'
import type { Experience, ExperienceCategory } from './types'
import { readableExperiencesError } from './readableExperiencesError'
import { ExperienceManagementSlideOver } from './ExperienceManagementSlideOver'

interface ExperiencesTabProps {
  hotelId: string
  canManage: boolean
}

export function ExperiencesTab({ hotelId, canManage }: ExperiencesTabProps) {
  const [experiences, setExperiences] = useState<Experience[]>([])
  const [categories, setCategories] = useState<ExperienceCategory[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const [managing, setManaging] = useState<Experience | null>(null)
  const [search, setSearch] = useState('')
  const [confirmDialog, confirm] = useConfirm()
  const pushUndo = useUndo()

  const load = useCallback(async () => {
    try {
      setError(null)
      const [nextExperiences, nextCategories] = await Promise.all([
        listExperiences(supabase, hotelId),
        listCategories(supabase, hotelId),
      ])
      setExperiences(nextExperiences)
      setCategories(nextCategories)
    } catch (cause) {
      setError(readableExperiencesError(cause))
    } finally {
      setLoading(false)
    }
  }, [hotelId])

  useEffect(() => { void load() }, [load])

  useEffect(() => {
    const unsubscribeExperiences = subscribeToExperiences(supabase, hotelId, () => void load())
    const unsubscribeCategories = subscribeToCategories(supabase, hotelId, () => void load())
    return () => {
      unsubscribeExperiences()
      unsubscribeCategories()
    }
  }, [hotelId, load])

  async function toggleActive(experience: Experience) {
    const wasActive = experience.active
    setExperiences((current) => current.map((e) => e.id === experience.id ? { ...e, active: !e.active } : e))
    try {
      await updateExperience(supabase, experience.id, { active: !wasActive })
      pushUndo({
        message: `"${experience.name}" ${wasActive ? 'nascosta' : 'resa visibile'}.`,
        undo: async () => {
          await updateExperience(supabase, experience.id, { active: wasActive })
          await load()
        },
      })
    } catch (cause) {
      setError(readableExperiencesError(cause))
      await load()
    }
  }

  async function onDelete(experience: Experience) {
    const confirmed = await confirm({
      title: 'Eliminare l’esperienza?',
      description: `"${experience.name}" verrà rimossa dal catalogo. Le prenotazioni già fatte non saranno eliminate.`,
      confirmLabel: 'Elimina',
    })
    if (!confirmed) return
    try {
      await deleteExperience(supabase, experience.id)
      setManaging(null)
      await load()
      pushUndo({
        message: `"${experience.name}" eliminata.`,
        undo: async () => {
          await restoreExperience(supabase, experience)
          await load()
        },
      })
    } catch (cause) {
      setError(readableExperiencesError(cause))
    }
  }

  const categoryName = (id: string) => categories.find((c) => c.id === id)?.name ?? '—'
  const q = search.trim().toLowerCase()
  const visible = experiences.filter((e) => !q || e.name.toLowerCase().includes(q) || categoryName(e.category_id).toLowerCase().includes(q))

  return (
    <>
    <FullscreenableCard label="Esperienze">
      <div className="section-heading split">
        <div><h2>Esperienze</h2><p>Attività prenotabili con slot e capienza, gestite dalla struttura o da un operatore esterno.</p></div>
        {canManage && categories.length > 0 ? <button className="secondary-action" type="button" onClick={() => setCreating(true)}><Plus size={16} /> Nuova esperienza</button> : null}
      </div>
      {error ? <div className="shell-alert error" role="alert">{error}</div> : null}
      {canManage && categories.length === 0 && !loading ? (
        <p className="muted dining-empty-hint">Crea prima una categoria dal tab "Categorie" per poter aggiungere un'esperienza.</p>
      ) : null}
      <div className="dining-grid-toolbar" style={{ padding: '0 20px 14px' }}>
        <div className="dining-search-box">
          <Search size={15} />
          <input type="search" placeholder="Cerca esperienza, categoria…" value={search} onChange={(event) => setSearch(event.target.value)} />
        </div>
      </div>
      <div>
        {visible.map((experience) => (
          <div className="dining-cat-row" key={experience.id} onClick={() => canManage && setManaging(experience)}>
            {experience.image_url
              ? <img className="dining-rest-thumb" src={experience.image_url} alt="" />
              : <div className="dining-rest-thumb"><Compass size={16} /></div>}
            <div className="dining-rest-main">
              <strong>{experience.name}</strong>
              <span className="muted" style={{ fontSize: 12 }}>
                {categoryName(experience.category_id)}
                {experience.max_participants != null ? ` · max ${experience.max_participants} partecipanti` : ''}
                {experience.variants.length ? ` · ${experience.variants.length} opzioni` : experience.price != null ? ` · € ${experience.price.toLocaleString('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : ''}
              </span>
            </div>
            <div className="dining-switch-cell" onClick={canManage ? (event) => event.stopPropagation() : undefined}>
              <Switch checked={experience.active} onChange={() => void toggleActive(experience)} aria-label={`Visibile — ${experience.name}`} disabled={!canManage} />
            </div>
            {canManage ? (
              <div style={{ display: 'flex', gap: 6 }} onClick={(event) => event.stopPropagation()}>
                <button type="button" className="dining-activity-btn" title="Gestisci" aria-label={`Gestisci ${experience.name}`} onClick={() => setManaging(experience)}><Settings2 size={16} /></button>
                <button type="button" className="dining-activity-btn" title="Elimina" aria-label={`Elimina ${experience.name}`} onClick={() => void onDelete(experience)}><Trash2 size={16} /></button>
              </div>
            ) : <span />}
          </div>
        ))}
        {!loading && visible.length === 0 ? <p className="muted dining-empty-hint">Nessuna esperienza trovata.</p> : null}
      </div>
    </FullscreenableCard>

      <CreateExperienceModal
        open={creating}
        categories={categories}
        hotelId={hotelId}
        onClose={() => setCreating(false)}
        onSaved={async (experience) => {
          setCreating(false)
          await load()
          setManaging(experience)
          pushUndo({ message: 'Esperienza creata', undo: async () => {
            await deleteExperience(supabase, experience.id)
            setManaging(null)
            await load()
          } })
        }}
      />
      <ExperienceManagementSlideOver
        experience={managing}
        categories={categories}
        hotelId={hotelId}
        onClose={() => setManaging(null)}
        onSaved={async () => { await load() }}
      />
      {confirmDialog}
    </>
  )
}

function CreateExperienceModal({ open, categories, hotelId, onClose, onSaved }: {
  open: boolean
  categories: ExperienceCategory[]
  hotelId: string
  onClose: () => void
  onSaved: (experience: Experience) => Promise<void>
}) {
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [categoryId, setCategoryId] = useState('')
  const [variants, setVariants] = useState<Variant[]>([])
  const [terms, setTerms] = useState('')

  useEffect(() => {
    if (open) {
      setSaving(false)
      setError(null)
      setName('')
      setVariants([])
      setTerms('')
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
      const experience = await createExperience(supabase, hotelId, {
        category_id: categoryId,
        partner_id: null,
        name: name.trim(),
        description: null,
        duration_minutes: null,
        max_participants: null,
        variants,
        cancellation_terms: terms.trim() ? { it: terms.trim() } : {},
      })
      await onSaved(experience)
    } catch (cause) {
      setError(readableExperiencesError(cause))
      setSaving(false)
    }
  }

  return (
    <Modal
      open={open}
      title="Nuova esperienza"
      onClose={onClose}
      dismissible={false}
      footer={(
        <>
          <Button variant="secondary" onClick={onClose}>Annulla</Button>
          <Button variant="primary" type="submit" form="experience-create-form" disabled={saving}>{saving ? 'Creazione…' : 'Crea'}</Button>
        </>
      )}
    >
      <form className="modal-form" id="experience-create-form" onSubmit={submit}>
        <label className="form-field"><span>Nome</span><input required minLength={1} maxLength={120} value={name} onChange={(e) => setName(e.target.value)} /></label>
        <label className="form-field"><span>Categoria</span>
          <Select id="new-experience-category" name="category_id" value={categoryId} onChange={setCategoryId}>
            {categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
          </Select>
        </label>
        {error ? <p className="form-error" role="alert">{error}</p> : null}
        <VariantEditor value={variants} onChange={setVariants} terms={terms} onTerms={setTerms} />
        <p className="muted">Potrai aggiungere descrizione, capienza complessiva e collegare un operatore partner dopo la creazione.</p>
      </form>
    </Modal>
  )
}
