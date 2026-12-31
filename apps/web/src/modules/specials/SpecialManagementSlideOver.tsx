import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react'
import { Trash2 } from 'lucide-react'
import { Button, useUndo } from '@homisuite/ui'
import { Select } from '../../components/Select'
import { Switch } from '../../components/Switch'
import { TranslationsEditor } from '../../components/TranslationsEditor'
import { supabase } from '../../core/client'
import { specialPartnerOptions, updateSpecial } from './api'
import type { Special, SpecialCategory } from './types'
import { COMMISSION_BASIS_LABELS, COMMISSION_TYPE_LABELS, type CommissionBasis, type CommissionType } from '../dining/types'
import { readableSpecialsError } from './readableSpecialsError'
import { SlideOver } from '../dining/SlideOver'

const ITEM_PHOTO_BUCKET = 'specials-item-photos'
const ITEM_PHOTO_MAX_BYTES = 3 * 1024 * 1024
const ITEM_PHOTO_ACCEPT = 'image/jpeg,image/png,image/webp'

interface SpecialManagementSlideOverProps {
  special: Special | null
  categories: SpecialCategory[]
  hotelId: string
  onClose: () => void
  onSaved: () => Promise<void>
}

export function SpecialManagementSlideOver({ special, categories, hotelId, onClose, onSaved }: SpecialManagementSlideOverProps) {
  const pushUndo = useUndo()
  const [partners, setPartners] = useState<{ id: string; name: string }[]>([])
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [form, setForm] = useState<Partial<Special>>({})
  const [photoUrl, setPhotoUrl] = useState<string | null>(null)
  const [photoBusy, setPhotoBusy] = useState(false)
  const [photoError, setPhotoError] = useState<string | null>(null)
  const photoInputRef = useRef<HTMLInputElement>(null)
  const [nameI18n, setNameI18n] = useState<Record<string, string>>({})
  const [descriptionI18n, setDescriptionI18n] = useState<Record<string, string>>({})

  const load = useCallback(() => {
    if (!special) return
    setError(null)
    setForm({
      name: special.name,
      partner_id: special.partner_id,
      category_id: special.category_id,
      description: special.description,
      allows_quantity: special.allows_quantity,
      price: special.price,
      commission_type: special.commission_type,
      commission_basis: special.commission_basis,
      commission_rate: special.commission_rate,
      active: special.active,
    })
    void specialPartnerOptions(supabase, hotelId).then(setPartners).catch(() => setError('Impossibile caricare i partner.'))
    setPhotoBusy(false)
    setPhotoError(null)
    setPhotoUrl(special.image_url)
    setNameI18n(special.name_i18n)
    setDescriptionI18n(special.description_i18n)
  }, [special, hotelId])

  useEffect(() => { load() }, [load])

  async function onPhotoChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    if (photoInputRef.current) photoInputRef.current.value = ''
    if (!file || !special) return
    if (!ITEM_PHOTO_ACCEPT.split(',').includes(file.type)) { setPhotoError('Usa un file JPG, PNG o WEBP.'); return }
    if (file.size > ITEM_PHOTO_MAX_BYTES) { setPhotoError('Il file supera i 3 MB consentiti.'); return }
    setPhotoBusy(true)
    setPhotoError(null)
    try {
      const path = `${hotelId}/${special.id}`
      const { error: uploadError } = await supabase.storage.from(ITEM_PHOTO_BUCKET).upload(path, file, { upsert: true, contentType: file.type })
      if (uploadError) throw uploadError
      const publicUrl = supabase.storage.from(ITEM_PHOTO_BUCKET).getPublicUrl(path).data.publicUrl
      const versionedUrl = `${publicUrl}?v=${Date.now()}`
      await updateSpecial(supabase, special.id, { image_url: versionedUrl })
      setPhotoUrl(versionedUrl)
      await onSaved()
    } catch {
      setPhotoError('Non è stato possibile caricare la foto.')
    } finally {
      setPhotoBusy(false)
    }
  }

  async function onPhotoRemove() {
    if (!special) return
    setPhotoBusy(true)
    setPhotoError(null)
    try {
      const { error: removeError } = await supabase.storage.from(ITEM_PHOTO_BUCKET).remove([`${hotelId}/${special.id}`])
      if (removeError) throw removeError
      await updateSpecial(supabase, special.id, { image_url: null })
      setPhotoUrl(null)
      await onSaved()
    } catch {
      setPhotoError('Non è stato possibile rimuovere la foto.')
    } finally {
      setPhotoBusy(false)
    }
  }

  async function save() {
    if (!special) return
    if (!form.name?.trim() || !form.category_id) {
      setError('Nome e categoria sono obbligatori.')
      return
    }
    setSaving(true)
    setError(null)
    try {
      await updateSpecial(supabase, special.id, {
        name: form.name.trim(),
        partner_id: form.partner_id ?? null,
        category_id: form.category_id,
        description: form.description || null,
        allows_quantity: form.allows_quantity ?? special.allows_quantity,
        // `?? null`, not `?? special.price`: null is a real, intentional
        // value here (price cleared), same shape as Experiences' own
        // duration_minutes/max_participants.
        price: form.price ?? null,
        commission_type: form.commission_type ?? null,
        commission_basis: form.commission_type ? (form.commission_basis ?? 'total') : null,
        commission_rate: form.commission_type && form.commission_rate != null ? form.commission_rate : null,
        active: form.active ?? special.active,
        name_i18n: nameI18n,
        description_i18n: descriptionI18n,
      })
      pushUndo({ message: 'Special salvato', undo: async () => {
        const { name, category_id, description, allows_quantity, price, active, name_i18n, description_i18n, partner_id, commission_type, commission_basis, commission_rate } = special
        await updateSpecial(supabase, special.id, { name, category_id, description, allows_quantity, price, active, name_i18n, description_i18n, partner_id, commission_type, commission_basis, commission_rate })
        await onSaved()
      } })
      await onSaved()
      onClose()
    } catch (cause) {
      setError(readableSpecialsError(cause))
    } finally {
      setSaving(false)
    }
  }

  if (!special) return null
  const categoryName = categories.find((c) => c.id === (form.category_id ?? special.category_id))?.name ?? '—'

  return (
    <SlideOver
      open={Boolean(special)}
      onClose={onClose}
      title={special.name}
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
        <label className="form-field span2"><span>Partner</span>
          <Select id="special-partner" name="partner_id" value={form.partner_id ?? ''} onChange={id => setForm(f => ({ ...f, partner_id: id || null }))}>
            <option value="">Gestione interna</option>
            {partners.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </Select>
        </label>
        <label className="form-field span2"><span>Nome</span><input required value={form.name ?? ''} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} /></label>
        <label className="form-field"><span>Categoria</span>
          <Select id="special-category" name="category_id" value={form.category_id ?? ''} onChange={(v) => setForm((f) => ({ ...f, category_id: v }))}>
            {categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
          </Select>
        </label>
        <label className="form-field"><span>Quantità variabile</span>
          <Switch checked={form.allows_quantity ?? special.allows_quantity} onChange={() => setForm((f) => ({ ...f, allows_quantity: !(f.allows_quantity ?? special.allows_quantity) }))} aria-label="Quantità variabile" />
        </label>
        <label className="form-field"><span>Prezzo (€)</span>
          <input
            type="number" min={0} step={0.5}
            value={form.price ?? ''}
            onChange={(e) => setForm((f) => ({ ...f, price: e.target.value === '' ? null : Number(e.target.value) }))}
            placeholder="Non impostato"
          />
        </label>
        <label className="form-field span2"><span>Visibile</span>
          <Switch checked={form.active ?? special.active} onChange={() => setForm((f) => ({ ...f, active: !(f.active ?? special.active) }))} aria-label="Visibile" />
        </label>
        <label className="form-field span2"><span>Descrizione</span><textarea rows={3} value={form.description ?? ''} onChange={(e) => setForm((f) => ({ ...f, description: e.target.value || null }))} /></label>
        <TranslationsEditor label="Traduzioni nome" value={nameI18n} onChange={setNameI18n} />
        <TranslationsEditor label="Traduzioni descrizione" value={descriptionI18n} onChange={setDescriptionI18n} multiline />
      </div>
      {form.partner_id ? (
        <>
          <div className="form-field span2" style={{ marginTop: 14 }}>
            <span>Provvigione per questo item (facoltativa)</span>
            <small>Se non impostata, si usa l'accordo commerciale generico del partner (Impostazioni).</small>
          </div>
          <div className="dining-field-grid">
            <label className="form-field"><span>Tipo</span>
              <Select id="special-commission-type" name="commission_type" value={form.commission_type ?? ''} onChange={(v) => setForm((f) => ({ ...f, commission_type: (v || null) as CommissionType | null }))}>
                <option value="">— Usa il generico —</option>
                {Object.entries(COMMISSION_TYPE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </Select>
            </label>
            {form.commission_type ? (
              <>
                <label className="form-field"><span>Calcolata</span>
                  <Select id="special-commission-basis" name="commission_basis" value={form.commission_basis ?? 'total'} onChange={(v) => setForm((f) => ({ ...f, commission_basis: v as CommissionBasis }))}>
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
