import { useCallback, useEffect, useState } from 'react'
import { Button, useUndo } from '@homisuite/ui'
import { Select } from '../../components/Select'
import { Switch } from '../../components/Switch'
import { supabase } from '../../core/client'
import { createServicePartner, listServicePartners } from '../dining/api'
import type { ServicePartner } from '../dining/types'
import { updateExperience } from './api'
import type { Experience, ExperienceCategory } from './types'
import { readableExperiencesError } from './readableExperiencesError'
import { SlideOver } from '../dining/SlideOver'

interface ExperienceManagementSlideOverProps {
  experience: Experience | null
  categories: ExperienceCategory[]
  onClose: () => void
  onSaved: () => Promise<void>
}

export function ExperienceManagementSlideOver({ experience, categories, onClose, onSaved }: ExperienceManagementSlideOverProps) {
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const pushUndo = useUndo()

  const [form, setForm] = useState<Partial<Experience>>({})
  const [partners, setPartners] = useState<ServicePartner[]>([])
  const [linkingPartner, setLinkingPartner] = useState(false)
  const [creatingPartner, setCreatingPartner] = useState(false)
  const [newPartnerName, setNewPartnerName] = useState('')

  const load = useCallback(async () => {
    if (!experience) return
    setError(null)
    setForm({
      name: experience.name,
      category_id: experience.category_id,
      description: experience.description,
      duration_minutes: experience.duration_minutes,
      max_participants: experience.max_participants,
      partner_id: experience.partner_id,
      active: experience.active,
    })
    setCreatingPartner(false)
    setNewPartnerName('')
    try {
      setPartners(await listServicePartners(supabase, 'experience_operator'))
    } catch (cause) {
      setError(readableExperiencesError(cause))
    }
  }, [experience])

  useEffect(() => { void load() }, [load])

  async function save() {
    if (!experience) return
    if (!form.name?.trim() || !form.category_id) {
      setError('Nome e categoria sono obbligatori.')
      return
    }
    setSaving(true)
    setError(null)
    try {
      await updateExperience(supabase, experience.id, {
        name: form.name.trim(),
        category_id: form.category_id,
        description: form.description || null,
        duration_minutes: form.duration_minutes ?? null,
        max_participants: form.max_participants ?? null,
        active: form.active ?? experience.active,
      })
      await onSaved()
      onClose()
    } catch (cause) {
      setError(readableExperiencesError(cause))
    } finally {
      setSaving(false)
    }
  }

  async function linkPartner(nextPartnerId: string | null, options?: { silent?: boolean }) {
    if (!experience) return
    const previous = form.partner_id ?? null
    setForm((f) => ({ ...f, partner_id: nextPartnerId }))
    setLinkingPartner(true)
    try {
      await updateExperience(supabase, experience.id, { partner_id: nextPartnerId })
      await onSaved()
      if (!options?.silent) {
        pushUndo({
          message: nextPartnerId ? 'Operatore collegato.' : 'Operatore scollegato.',
          undo: async () => {
            await updateExperience(supabase, experience.id, { partner_id: previous })
            setForm((f) => ({ ...f, partner_id: previous }))
            await onSaved()
          },
        })
      }
    } catch (cause) {
      setError(readableExperiencesError(cause))
      setForm((f) => ({ ...f, partner_id: previous }))
    } finally {
      setLinkingPartner(false)
    }
  }

  async function createAndLinkPartner() {
    const name = newPartnerName.trim()
    if (!name) return
    setLinkingPartner(true)
    try {
      const partner = await createServicePartner(supabase, 'experience_operator', name)
      setPartners((current) => [...current, partner].sort((a, b) => a.name.localeCompare(b.name, 'it')))
      setCreatingPartner(false)
      setNewPartnerName('')
      await linkPartner(partner.id, { silent: true })
      pushUndo({
        message: `Operatore "${partner.name}" creato e collegato.`,
        undo: async () => {
          if (!experience) return
          await updateExperience(supabase, experience.id, { partner_id: null })
          setForm((f) => ({ ...f, partner_id: null }))
          await onSaved()
        },
      })
    } catch (cause) {
      setError(readableExperiencesError(cause))
    } finally {
      setLinkingPartner(false)
    }
  }

  if (!experience) return null
  const categoryName = categories.find((c) => c.id === (form.category_id ?? experience.category_id))?.name ?? '—'

  return (
    <SlideOver
      open={Boolean(experience)}
      onClose={onClose}
      title={experience.name}
      description={categoryName}
      footer={(
        <>
          <Button variant="secondary" onClick={onClose}>Annulla</Button>
          <Button variant="primary" onClick={() => void save()} disabled={saving}>{saving ? 'Salvataggio…' : 'Salva'}</Button>
        </>
      )}
    >
      {error ? <p className="form-error" role="alert">{error}</p> : null}
      <div className="dining-field-grid">
        <label className="form-field span2"><span>Nome</span><input required value={form.name ?? ''} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} /></label>
        <label className="form-field"><span>Categoria</span>
          <Select id="experience-category" name="category_id" value={form.category_id ?? ''} onChange={(v) => setForm((f) => ({ ...f, category_id: v }))}>
            {categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
          </Select>
        </label>
        <label className="form-field"><span>Durata (minuti)</span><input type="number" min={1} value={form.duration_minutes ?? ''} onChange={(e) => setForm((f) => ({ ...f, duration_minutes: e.target.value ? Number(e.target.value) : null }))} /></label>
        <label className="form-field"><span>Partecipanti massimi per slot</span><input type="number" min={1} value={form.max_participants ?? ''} onChange={(e) => setForm((f) => ({ ...f, max_participants: e.target.value ? Number(e.target.value) : null }))} /></label>
        <label className="form-field span2"><span>Visibile</span>
          <Switch checked={form.active ?? experience.active} onChange={() => setForm((f) => ({ ...f, active: !(f.active ?? experience.active) }))} aria-label="Visibile" />
        </label>
        <label className="form-field span2"><span>Descrizione</span><textarea rows={3} value={form.description ?? ''} onChange={(e) => setForm((f) => ({ ...f, description: e.target.value || null }))} /></label>
      </div>

      <div className="dining-visibility-note" style={{ margin: '14px 0' }}>
        Collegare un operatore partner permette al suo account su Homisuite Partner di vedere e confermare le prenotazioni di questa esperienza. Senza un operatore collegato, le prenotazioni si gestiscono solo da qui.
      </div>
      <div className="dining-field-grid">
        <label className="form-field span2">
          <span>Operatore partner {linkingPartner ? '(salvataggio…)' : ''}</span>
          <Select
            id="experience-partner"
            name="partner_id"
            value={form.partner_id ?? ''}
            disabled={linkingPartner}
            onChange={(v) => {
              if (v === '__new__') { setCreatingPartner(true); return }
              void linkPartner(v || null)
            }}
          >
            <option value="">— nessuno (gestita dalla struttura) —</option>
            {partners.map((partner) => <option key={partner.id} value={partner.id}>{partner.name}</option>)}
            <option value="__new__">+ Nuovo operatore…</option>
          </Select>
        </label>
        {creatingPartner ? (
          <label className="form-field span2">
            <span>Nome del nuovo operatore</span>
            <div style={{ display: 'flex', gap: 8 }}>
              <input autoFocus value={newPartnerName} onChange={(e) => setNewPartnerName(e.target.value)} />
              <Button variant="secondary" onClick={() => void createAndLinkPartner()} disabled={linkingPartner || !newPartnerName.trim()}>Crea e collega</Button>
              <Button variant="secondary" onClick={() => { setCreatingPartner(false); setNewPartnerName('') }}>Annulla</Button>
            </div>
          </label>
        ) : null}
      </div>
    </SlideOver>
  )
}
