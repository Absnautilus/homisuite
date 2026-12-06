import { useCallback, useEffect, useState } from 'react'
import { Button } from '@homisuite/ui'
import { Select } from '../../components/Select'
import { Switch } from '../../components/Switch'
import { supabase } from '../../core/client'
import { updateSpecial } from './api'
import type { Special, SpecialCategory } from './types'
import { readableSpecialsError } from './readableSpecialsError'
import { SlideOver } from '../dining/SlideOver'

interface SpecialManagementSlideOverProps {
  special: Special | null
  categories: SpecialCategory[]
  onClose: () => void
  onSaved: () => Promise<void>
}

// No partner-linking section here, unlike Experiences' own
// ExperienceManagementSlideOver: specials.partner_id exists in the schema
// for a future partner-fulfilled item, but no partner account/UI exists
// yet -- see the backend migration's own header.
export function SpecialManagementSlideOver({ special, categories, onClose, onSaved }: SpecialManagementSlideOverProps) {
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [form, setForm] = useState<Partial<Special>>({})

  const load = useCallback(() => {
    if (!special) return
    setError(null)
    setForm({
      name: special.name,
      category_id: special.category_id,
      description: special.description,
      allows_quantity: special.allows_quantity,
      active: special.active,
    })
  }, [special])

  useEffect(() => { load() }, [load])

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
        category_id: form.category_id,
        description: form.description || null,
        allows_quantity: form.allows_quantity ?? special.allows_quantity,
        active: form.active ?? special.active,
      })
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
      <div className="dining-field-grid">
        <label className="form-field span2"><span>Nome</span><input required value={form.name ?? ''} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} /></label>
        <label className="form-field"><span>Categoria</span>
          <Select id="special-category" name="category_id" value={form.category_id ?? ''} onChange={(v) => setForm((f) => ({ ...f, category_id: v }))}>
            {categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
          </Select>
        </label>
        <label className="form-field"><span>Quantità variabile</span>
          <Switch checked={form.allows_quantity ?? special.allows_quantity} onChange={() => setForm((f) => ({ ...f, allows_quantity: !(f.allows_quantity ?? special.allows_quantity) }))} aria-label="Quantità variabile" />
        </label>
        <label className="form-field span2"><span>Visibile</span>
          <Switch checked={form.active ?? special.active} onChange={() => setForm((f) => ({ ...f, active: !(f.active ?? special.active) }))} aria-label="Visibile" />
        </label>
        <label className="form-field span2"><span>Descrizione</span><textarea rows={3} value={form.description ?? ''} onChange={(e) => setForm((f) => ({ ...f, description: e.target.value || null }))} /></label>
      </div>
    </SlideOver>
  )
}
