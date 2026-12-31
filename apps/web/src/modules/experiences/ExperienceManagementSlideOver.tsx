import { VariantEditor } from '@homisuite/ui'
import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react'
import { Trash2 } from 'lucide-react'
import { Button, useUndo } from '@homisuite/ui'
import { Select } from '../../components/Select'
import { Switch } from '../../components/Switch'
import { TranslationsEditor } from '../../components/TranslationsEditor'
import { supabase } from '../../core/client'
import { createServicePartner, listServicePartners } from '../dining/api'
import type { ServicePartner } from '../dining/types'
import { updateExperience } from './api'
import type { Experience, ExperienceCategory } from './types'
import { COMMISSION_BASIS_LABELS, COMMISSION_TYPE_LABELS, type CommissionBasis, type CommissionType } from '../dining/types'
import { readableExperiencesError } from './readableExperiencesError'
import { SlideOver } from '../dining/SlideOver'

const ITEM_PHOTO_BUCKET = 'experiences-item-photos'
const ITEM_PHOTO_MAX_BYTES = 3 * 1024 * 1024
const ITEM_PHOTO_ACCEPT = 'image/jpeg,image/png,image/webp'

interface ExperienceManagementSlideOverProps {
  experience: Experience | null
  categories: ExperienceCategory[]
  hotelId: string
  onClose: () => void
  onSaved: () => Promise<void>
}

export function ExperienceManagementSlideOver({ experience, categories, hotelId, onClose, onSaved }: ExperienceManagementSlideOverProps) {
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const pushUndo = useUndo()

  const [form, setForm] = useState<Partial<Experience>>({})
  const [partners, setPartners] = useState<ServicePartner[]>([])
  const [linkingPartner, setLinkingPartner] = useState(false)
  const [creatingPartner, setCreatingPartner] = useState(false)
  const [newPartnerName, setNewPartnerName] = useState('')
  const [photoUrl, setPhotoUrl] = useState<string | null>(null)
  const [photoBusy, setPhotoBusy] = useState(false)
  const [photoError, setPhotoError] = useState<string | null>(null)
  const photoInputRef = useRef<HTMLInputElement>(null)
  const [nameI18n, setNameI18n] = useState<Record<string, string>>({})
  const [descriptionI18n, setDescriptionI18n] = useState<Record<string, string>>({})

  const load = useCallback(async () => {
    if (!experience) return
    setError(null)
    setForm({
      name: experience.name,
      category_id: experience.category_id,
      description: experience.description,
      duration_minutes: experience.duration_minutes,
      max_participants: experience.max_participants,
      price: experience.price,
      cancellation_terms: experience.cancellation_terms,
      variants: experience.variants,
      partner_id: experience.partner_id,
      commission_type: experience.commission_type,
      commission_basis: experience.commission_basis,
      commission_rate: experience.commission_rate,
      active: experience.active,
    })
    setCreatingPartner(false)
    setNewPartnerName('')
    setPhotoBusy(false)
    setPhotoError(null)
    setPhotoUrl(experience.image_url)
    setNameI18n(experience.name_i18n)
    setDescriptionI18n(experience.description_i18n)
    try {
      setPartners(await listServicePartners(supabase, 'experience_partners'))
    } catch (cause) {
      setError(readableExperiencesError(cause))
    }
  }, [experience])

  useEffect(() => { void load() }, [load])

  async function onPhotoChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    if (photoInputRef.current) photoInputRef.current.value = ''
    if (!file || !experience) return
    if (!ITEM_PHOTO_ACCEPT.split(',').includes(file.type)) { setPhotoError('Usa un file JPG, PNG o WEBP.'); return }
    if (file.size > ITEM_PHOTO_MAX_BYTES) { setPhotoError('Il file supera i 3 MB consentiti.'); return }
    setPhotoBusy(true)
    setPhotoError(null)
    try {
      const path = `${hotelId}/${experience.id}`
      const { error: uploadError } = await supabase.storage.from(ITEM_PHOTO_BUCKET).upload(path, file, { upsert: true, contentType: file.type })
      if (uploadError) throw uploadError
      const publicUrl = supabase.storage.from(ITEM_PHOTO_BUCKET).getPublicUrl(path).data.publicUrl
      const versionedUrl = `${publicUrl}?v=${Date.now()}`
      await updateExperience(supabase, experience.id, { image_url: versionedUrl })
      setPhotoUrl(versionedUrl)
      await onSaved()
    } catch {
      setPhotoError('Non è stato possibile caricare la foto.')
    } finally {
      setPhotoBusy(false)
    }
  }

  async function onPhotoRemove() {
    if (!experience) return
    setPhotoBusy(true)
    setPhotoError(null)
    try {
      const { error: removeError } = await supabase.storage.from(ITEM_PHOTO_BUCKET).remove([`${hotelId}/${experience.id}`])
      if (removeError) throw removeError
      await updateExperience(supabase, experience.id, { image_url: null })
      setPhotoUrl(null)
      await onSaved()
    } catch {
      setPhotoError('Non è stato possibile rimuovere la foto.')
    } finally {
      setPhotoBusy(false)
    }
  }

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
        duration_minutes: form.variants?.length ? null : form.duration_minutes ?? null,
        max_participants: form.max_participants ?? null,
        price: form.variants?.length ? null : form.price ?? null,
        variants: form.variants,
        cancellation_terms: form.cancellation_terms,
        commission_type: form.commission_type ?? null,
        commission_basis: form.commission_type ? (form.commission_basis ?? 'total') : null,
        commission_rate: form.commission_type && form.commission_rate != null ? form.commission_rate : null,
        active: form.active ?? experience.active,
        name_i18n: nameI18n,
        description_i18n: descriptionI18n,
      })
      pushUndo({ message: 'Esperienza salvata', undo: async () => {
        const { name, category_id, description, duration_minutes, max_participants, price, active, name_i18n, description_i18n, variants, cancellation_terms, commission_type, commission_basis, commission_rate } = experience
        await updateExperience(supabase, experience.id, { name, category_id, description, duration_minutes, max_participants, price, active, name_i18n, description_i18n, variants, cancellation_terms, commission_type, commission_basis, commission_rate })
        await onSaved()
      } })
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
      <div className="form-field" style={{ marginBottom: 14 }}>
        <span>Foto</span>
        <div className="logo-picker">
          {photoUrl ? <img src={photoUrl} alt="" className="logo-picker-preview" /> : <div className="logo-picker-placeholder" aria-hidden="true" />}
          <div className="logo-picker-actions">
            <Button type="button" variant="secondary" onClick={() => photoInputRef.current?.click()} disabled={photoBusy}>
              {photoBusy ? 'Attendere…' : photoUrl ? 'Cambia foto' : 'Carica foto'}
            </Button>
            {photoUrl ? <button className="dining-activity-btn" type="button" title="Rimuovi foto" aria-label="Rimuovi foto" onClick={() => void onPhotoRemove()} disabled={photoBusy}><Trash2 size={15} /></button> : null}
            <input ref={photoInputRef} type="file" accept={ITEM_PHOTO_ACCEPT} hidden onChange={onPhotoChange} />
          </div>
        </div>
        <small>JPG, PNG o WEBP · max 3 MB</small>
        {photoError ? <p className="form-error" role="alert">{photoError}</p> : null}
      </div>
      <div className="dining-field-grid">
        <label className="form-field span2"><span>Nome</span><input required value={form.name ?? ''} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} /></label>
        <label className="form-field"><span>Categoria</span>
          <Select id="experience-category" name="category_id" value={form.category_id ?? ''} onChange={(v) => setForm((f) => ({ ...f, category_id: v }))}>
            {categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
          </Select>
        </label>
        {!form.variants?.length && <label className="form-field"><span>Durata (minuti)</span><input type="number" min={1} value={form.duration_minutes ?? ''} onChange={(e) => setForm((f) => ({ ...f, duration_minutes: e.target.value ? Number(e.target.value) : null }))} /></label>}
        <label className="form-field"><span>Partecipanti massimi per slot</span><input type="number" min={1} value={form.max_participants ?? ''} onChange={(e) => setForm((f) => ({ ...f, max_participants: e.target.value ? Number(e.target.value) : null }))} /></label>
        {!form.variants?.length && <label className="form-field"><span>Prezzo (€)</span><input type="number" min={0} step={0.5} value={form.price ?? ''} onChange={(e) => setForm((f) => ({ ...f, price: e.target.value === '' ? null : Number(e.target.value) }))} placeholder="Non impostato" /></label>}
        <label className="form-field span2"><span>Visibile</span>
          <Switch checked={form.active ?? experience.active} onChange={() => setForm((f) => ({ ...f, active: !(f.active ?? experience.active) }))} aria-label="Visibile" />
        </label>
        <label className="form-field span2"><span>Descrizione</span><textarea rows={3} value={form.description ?? ''} onChange={(e) => setForm((f) => ({ ...f, description: e.target.value || null }))} /></label>
        {!form.variants?.length && form.price != null && <p className="muted span2">Aggiungendo la prima opzione, il prezzo attuale diventa la tariffa per persona. Verifica durata, capienza e tariffa prima di salvare.</p>}
        <VariantEditor value={form.variants ?? []} onChange={variants => setForm(f => {
          if (!f.variants?.length && variants.length && f.price != null) {
            const capacity = f.max_participants ?? 20
            const base = { id: variants[0].id, name: 'Standard', minutes: f.duration_minutes ?? variants[0].minutes,
              capacity, tiers: [{ min: 1, max: capacity, price: f.price, mode: 'person' as const }] }
            return { ...f, variants: [base] }
          }
          return { ...f, variants }
        })}
          terms={form.cancellation_terms?.it ?? ''} onTerms={it => setForm(f => ({ ...f, cancellation_terms: { ...f.cancellation_terms, it } }))} />
        <TranslationsEditor label="Traduzioni condizioni di cancellazione" multiline value={form.cancellation_terms ?? {}}
          onChange={cancellation_terms => setForm(f => ({ ...f, cancellation_terms }))} />
        <TranslationsEditor label="Traduzioni nome" value={nameI18n} onChange={setNameI18n} />
        <TranslationsEditor label="Traduzioni descrizione" value={descriptionI18n} onChange={setDescriptionI18n} multiline />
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
      {form.partner_id ? (
        <>
          <div className="form-field span2" style={{ marginTop: 14 }}>
            <span>Provvigione per questa esperienza (facoltativa)</span>
            <small>Se non impostata, si usa l'accordo commerciale generico dell'operatore (Impostazioni).</small>
          </div>
          <div className="dining-field-grid">
            <label className="form-field"><span>Tipo</span>
              <Select id="experience-commission-type" name="commission_type" value={form.commission_type ?? ''} onChange={(v) => setForm((f) => ({ ...f, commission_type: (v || null) as CommissionType | null }))}>
                <option value="">— Usa il generico —</option>
                {Object.entries(COMMISSION_TYPE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </Select>
            </label>
            {form.commission_type ? (
              <>
                <label className="form-field"><span>Calcolata</span>
                  <Select id="experience-commission-basis" name="commission_basis" value={form.commission_basis ?? 'total'} onChange={(v) => setForm((f) => ({ ...f, commission_basis: v as CommissionBasis }))}>
                    {Object.entries(COMMISSION_BASIS_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </Select>
                </label>
                <label className="form-field">
                  <span>Provvigione {form.commission_type === 'percentage' ? '(%)' : '(€)'}</span>
                  <input type="number" min={0} max={form.commission_type === 'percentage' ? 100 : undefined} step="0.01" value={form.commission_rate ?? ''} onChange={(e) => setForm((f) => ({ ...f, commission_rate: e.target.value === '' ? null : Number(e.target.value) }))} />
                </label>
              </>
            ) : null}
          </div>
        </>
      ) : null}
    </SlideOver>
  )
}
