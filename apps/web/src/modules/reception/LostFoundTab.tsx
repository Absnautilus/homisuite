import { useEffect, useState } from 'react'
import { PackageSearch, Phone } from 'lucide-react'
import { Button, Modal } from '@homisuite/ui'
import { supabase } from '../../core/client'
import { useModuleRuntime } from '../../core/ModuleRuntimeContext'
import { PageState } from '../../components/PageState'
import { createLostFoundItem, listLostFoundItems, setLostFoundStatus, subscribeToLostFoundItems } from './api'
import type { LostFoundItem, LostFoundStatus } from './types'

const STATUS_LABEL: Record<LostFoundStatus, string> = {
  in_custodia: 'In custodia', contattato: 'Ospite contattato', restituito: 'Restituito', smaltito: 'Smaltito',
}

function formatFoundAt(iso: string): string {
  return new Date(iso).toLocaleString('it-IT', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
}

export function LostFoundTab({ propertyId, canManage }: { propertyId: string; canManage: boolean }) {
  const runtime = useModuleRuntime()
  const [items, setItems] = useState<LostFoundItem[]>([])
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading')
  const [error, setError] = useState<string | null>(null)

  const [description, setDescription] = useState('')
  const [roomNumber, setRoomNumber] = useState('')
  const [foundLocation, setFoundLocation] = useState('')
  const [storageLocation, setStorageLocation] = useState('')
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  const [returning, setReturning] = useState<LostFoundItem | null>(null)
  const [returnedTo, setReturnedTo] = useState('')
  const [returnError, setReturnError] = useState<string | null>(null)

  async function reload() {
    try {
      setItems(await listLostFoundItems(supabase, propertyId))
      setState('ready')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
      setState('error')
    }
  }

  useEffect(() => {
    void reload()
    const unsubscribe = subscribeToLostFoundItems(supabase, propertyId, () => void reload())
    return unsubscribe
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [propertyId])

  async function submit() {
    if (!description.trim()) return
    setSaving(true)
    setFormError(null)
    try {
      await createLostFoundItem(supabase, propertyId, runtime.profile?.id ?? null, {
        description: description.trim(), room_number: roomNumber.trim() || null,
        found_location: foundLocation.trim() || null, storage_location: storageLocation.trim() || null,
      })
      setDescription('')
      setRoomNumber('')
      setFoundLocation('')
      setStorageLocation('')
    } catch (cause) {
      setFormError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setSaving(false)
    }
  }

  async function markContacted(item: LostFoundItem) {
    try {
      await setLostFoundStatus(supabase, item.id, 'contattato')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    }
  }

  async function confirmReturn() {
    if (!returning) return
    try {
      await setLostFoundStatus(supabase, returning.id, 'restituito', returnedTo.trim() || null, runtime.profile?.id ?? null)
      setReturning(null)
      setReturnedTo('')
    } catch (cause) {
      setReturnError(cause instanceof Error ? cause.message : String(cause))
    }
  }

  if (state === 'loading') return <PageState kind="loading" title="Caricamento oggetti smarriti…" />
  if (state === 'error') return <PageState kind="error" title="Impossibile caricare gli oggetti smarriti." description={error ?? undefined} />

  return (
    <div className="page-stack">
      {canManage ? (
        <section className="shell-card" style={{ padding: 16 }}>
          <h2 style={{ marginTop: 0 }}>Nuovo ritrovamento</h2>
          <div className="modal-form">
            <label className="form-field"><span>Descrizione oggetto</span>
              <input value={description} onChange={(event) => setDescription(event.target.value)} maxLength={200} placeholder="Es. Caricabatterie telefono bianco" />
            </label>
            <label className="form-field"><span>Camera (opzionale)</span>
              <input value={roomNumber} onChange={(event) => setRoomNumber(event.target.value)} placeholder="Es. 204" />
            </label>
            <label className="form-field"><span>Luogo del ritrovamento (opzionale)</span>
              <input value={foundLocation} onChange={(event) => setFoundLocation(event.target.value)} placeholder="Es. Sotto il letto" />
            </label>
            <label className="form-field"><span>Dove è custodito (opzionale)</span>
              <input value={storageLocation} onChange={(event) => setStorageLocation(event.target.value)} placeholder="Es. Cassaforte reception" />
            </label>
          </div>
          {formError ? <p className="shell-alert error" role="alert" style={{ marginTop: 10 }}>{formError}</p> : null}
          <Button onClick={() => void submit()} disabled={saving || !description.trim()} style={{ marginTop: 10 }}>
            {saving ? 'Salvataggio…' : 'Registra ritrovamento'}
          </Button>
        </section>
      ) : null}

      <section className="shell-card" style={{ padding: 16 }}>
        <h2 style={{ marginTop: 0 }}>Oggetti smarriti</h2>
        {items.length === 0 ? (
          <p className="muted">Nessun oggetto registrato.</p>
        ) : (
          <ul className="handover-list">
            {items.map((item) => (
              <li key={item.id} className={`handover-item status-${item.status === 'restituito' || item.status === 'smaltito' ? 'resolved' : 'open'} priority-media`}>
                <div className="handover-item-icon"><PackageSearch size={15} /></div>
                <div className="handover-item-body">
                  <p className="handover-item-title">{item.description}</p>
                  <p className="handover-item-meta">
                    {formatFoundAt(item.found_at)}
                    {item.room_number ? ` · Camera ${item.room_number}` : ''}
                    {item.found_location ? ` · ${item.found_location}` : ''}
                    {item.storage_location ? ` · Custodito: ${item.storage_location}` : ''}
                    {' · '}{STATUS_LABEL[item.status]}
                    {item.returned_to ? ` a ${item.returned_to}` : ''}
                  </p>
                </div>
                {canManage && item.status === 'in_custodia' ? (
                  <div className="handover-item-actions">
                    <Button variant="ghost" onClick={() => void markContacted(item)} title="Segna ospite contattato"><Phone size={13} /></Button>
                    <Button variant="ghost" onClick={() => { setReturning(item); setReturnedTo(''); setReturnError(null) }}>Restituisci</Button>
                  </div>
                ) : null}
                {canManage && item.status === 'contattato' ? (
                  <div className="handover-item-actions">
                    <Button variant="ghost" onClick={() => { setReturning(item); setReturnedTo(''); setReturnError(null) }}>Restituisci</Button>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>

      <Modal
        open={returning !== null}
        title="Restituisci oggetto"
        description={returning?.description}
        onClose={() => setReturning(null)}
        footer={(
          <>
            <Button variant="secondary" onClick={() => setReturning(null)}>Annulla</Button>
            <Button variant="primary" onClick={() => void confirmReturn()}>Conferma restituzione</Button>
          </>
        )}
      >
        <label className="form-field"><span>Restituito a</span>
          <input value={returnedTo} onChange={(event) => setReturnedTo(event.target.value)} placeholder="Nome ospite o riferimento" />
        </label>
        {returnError ? <p className="shell-alert error" role="alert" style={{ marginTop: 10 }}>{returnError}</p> : null}
      </Modal>
    </div>
  )
}
