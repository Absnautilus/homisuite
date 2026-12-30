import { useState, type FormEvent } from 'react'
import { Button, Modal, useUndo } from '@homisuite/ui'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { FullscreenableCard } from '../../components/FullscreenableCard'
import { Select } from '../../components/Select'
import { supabase } from '../../core/client'
import {
  createInventoryItem,
  createStorageLocation,
  deleteInventoryItem,
  deleteStorageLocation,
  setSupplierOrderProgress,
  updateStorageLocation,
} from './api'
import { positionLabel, SUPPLIER_ORDER_STATUS_PILL } from './orderFlow'
import { SUPPLIER_ORDER_STATUS_LABELS, type InventoryItem, type ItemCategory, type StorageLocation, type SupplierOrder } from './types'

export const NEW = 'new'

export function readableError(cause: unknown, fallback: string): string {
  const code = (cause as { code?: string } | null)?.code
  if (code === '23505') return 'Esiste già una posizione con questo nome.'
  if (code === '23503') return 'La posizione contiene ancora merce: sposta prima gli ordini e gli articoli che si trovano lì.'
  return cause instanceof Error ? cause.message : fallback
}

export function MagazzinoPanel({ propertyId, canManage, orders, items, locations, supplierName, confirm, onEditOrder, onAdvance, reload }: {
  propertyId: string
  canManage: boolean
  orders: SupplierOrder[]
  items: InventoryItem[]
  locations: StorageLocation[]
  supplierName: (id: string) => string
  confirm: (options: { title: string; description: string; confirmLabel: string }) => Promise<boolean>
  onEditOrder: (order: SupplierOrder) => void
  onAdvance: (order: SupplierOrder) => void
  reload: () => Promise<void>
}) {
  const [locationFilter, setLocationFilter] = useState('')
  const [locationModal, setLocationModal] = useState<StorageLocation | typeof NEW | null>(null)
  const [error, setError] = useState<string | null>(null)
  const pushUndo = useUndo()

  const count = (status: SupplierOrder['status']) => orders.filter((o) => o.status === status).length
  const toPutAway = orders.filter((o) => o.status === 'consegnato' || o.status === 'catalogato')
  const stored = orders.filter((o) => o.status === 'immagazzinato')
  // A location deleted elsewhere must not leave the list filtered on nothing.
  const activeFilter = locations.some((l) => l.id === locationFilter) ? locationFilter : ''
  const visible = activeFilter ? stored.filter((o) => o.storage_location_id === activeFilter) : stored
  const itemName = (order: SupplierOrder) => items.find((i) => i.id === order.item_id)?.name ?? order.item_description

  async function onDelete(location: StorageLocation) {
    const confirmed = await confirm({
      title: 'Eliminare la posizione?',
      description: `"${location.name}" verrà rimossa dal magazzino.`,
      confirmLabel: 'Elimina',
    })
    if (!confirmed) return
    setError(null)
    try {
      await deleteStorageLocation(supabase, location.id)
      await reload()
      pushUndo({
        message: `"${location.name}" eliminata.`,
        undo: async () => {
          await createStorageLocation(supabase, propertyId, location.name, location.id)
          await reload()
        },
      })
    } catch (cause) {
      setError(readableError(cause, 'Impossibile eliminare la posizione.'))
    }
  }

  return (
    <>
      <div className="hk-stat-row">
        <div className="hk-stat tone-accent"><span className="n">{count('ordinato')}</span><span className="l">In arrivo</span></div>
        <div className="hk-stat tone-amber"><span className="n">{count('consegnato')}</span><span className="l">Da catalogare</span></div>
        <div className="hk-stat tone-amber"><span className="n">{count('catalogato')}</span><span className="l">Da immagazzinare</span></div>
        <div className="hk-stat tone-green"><span className="n">{stored.length}</span><span className="l">Immagazzinati</span></div>
      </div>

      {toPutAway.length > 0 ? (
        <FullscreenableCard label="Da sistemare">
          <div className="dining-grid-toolbar"><h2 style={{ margin: 0, fontSize: 15, flex: 1 }}>Da sistemare</h2></div>
          <div className="dining-grid-wrap">
            <table className="dining-dense">
              <thead><tr><th>Articolo</th><th>Quantità</th><th>Fornitore</th><th>Stato</th><th></th></tr></thead>
              <tbody>
                {toPutAway.map((order) => (
                  <tr key={order.id}>
                    <td>{itemName(order)}</td>
                    <td>{order.quantity}</td>
                    <td>{supplierName(order.supplier_id)}</td>
                    <td><span className={`hk-pill ${SUPPLIER_ORDER_STATUS_PILL[order.status]}`}>{SUPPLIER_ORDER_STATUS_LABELS[order.status]}</span></td>
                    <td>
                      {canManage ? (
                        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                          <Button variant="secondary" onClick={() => onAdvance(order)}>{order.status === 'consegnato' ? 'Cataloga' : 'Immagazzina'}</Button>
                        </div>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </FullscreenableCard>
      ) : null}

      <FullscreenableCard label="Merce in magazzino">
        <div className="dining-grid-toolbar">
          <h2 style={{ margin: 0, fontSize: 15, flex: 1 }}>Merce in magazzino</h2>
          {locations.length > 0 ? (
            <div style={{ minWidth: 200 }}>
              <Select id="hk-warehouse-filter" name="location-filter" value={activeFilter} onChange={setLocationFilter}>
                <option value="">Tutte le posizioni</option>
                {locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
              </Select>
            </div>
          ) : null}
        </div>
        {visible.length === 0 ? (
          <p style={{ padding: 20, color: 'var(--muted)', fontSize: 13 }}>{activeFilter ? 'Nessun ordine in questa posizione.' : 'Nessun ordine immagazzinato.'}</p>
        ) : (
          <div className="dining-grid-wrap">
            <table className="dining-dense">
              <thead><tr><th>Articolo</th><th>Dove si trova</th><th>Quantità arrivata</th><th>Fornitore</th><th></th></tr></thead>
              <tbody>
                {visible.map((order) => (
                  <tr key={order.id}>
                    <td>{itemName(order)}</td>
                    <td><strong>{positionLabel(order, locations) ?? '—'}</strong></td>
                    <td>{order.quantity}</td>
                    <td>{supplierName(order.supplier_id)}</td>
                    <td>
                      {canManage ? (
                        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                          <button type="button" className="dining-activity-btn" title="Modifica o sposta" aria-label={`Modifica o sposta ${itemName(order)}`} onClick={() => onEditOrder(order)}><Pencil size={15} /></button>
                        </div>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </FullscreenableCard>

      <FullscreenableCard label="Posizioni">
        <div className="dining-grid-toolbar">
          <h2 style={{ margin: 0, fontSize: 15, flex: 1 }}>Posizioni</h2>
          {canManage ? <Button variant="secondary" onClick={() => setLocationModal(NEW)}><Plus size={15} /> Nuova posizione</Button> : null}
        </div>
        {error ? <div className="shell-alert error" role="alert" style={{ margin: '0 20px 14px' }}>{error}</div> : null}
        {locations.length === 0 ? (
          <p style={{ padding: 20, color: 'var(--muted)', fontSize: 13 }}>Nessuna posizione creata. Aggiungi i luoghi in cui tieni la merce, ad esempio "Magazzino piano -1".</p>
        ) : (
          <div className="dining-grid-wrap">
            <table className="dining-dense">
              <thead><tr><th>Nome</th><th>Ordini immagazzinati</th><th></th></tr></thead>
              <tbody>
                {locations.map((location) => (
                  <tr key={location.id}>
                    <td>{location.name}</td>
                    <td>{stored.filter((o) => o.storage_location_id === location.id).length}</td>
                    <td>
                      {canManage ? (
                        <div style={{ display: 'flex', gap: 4, justifyContent: 'flex-end' }}>
                          <button type="button" className="dining-activity-btn" title="Modifica posizione" aria-label={`Modifica ${location.name}`} onClick={() => setLocationModal(location)}><Pencil size={15} /></button>
                          <button type="button" className="dining-activity-btn" title="Elimina posizione" aria-label={`Elimina ${location.name}`} onClick={() => void onDelete(location)}><Trash2 size={15} /></button>
                        </div>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </FullscreenableCard>

      {locationModal ? (
        <LocationModal
          propertyId={propertyId}
          location={locationModal === NEW ? null : locationModal}
          onClose={() => setLocationModal(null)}
          reload={reload}
        />
      ) : null}
    </>
  )
}

function LocationModal({ propertyId, location, onClose, reload }: {
  propertyId: string
  location: StorageLocation | null
  onClose: () => void
  reload: () => Promise<void>
}) {
  const [name, setName] = useState(location?.name ?? '')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const pushUndo = useUndo()

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!name.trim()) return
    setSubmitting(true)
    setError(null)
    try {
      if (location) {
        await updateStorageLocation(supabase, location.id, name.trim())
        pushUndo({
          message: 'Posizione rinominata.',
          undo: async () => {
            await updateStorageLocation(supabase, location.id, location.name)
            await reload()
          },
        })
      } else {
        const created = await createStorageLocation(supabase, propertyId, name.trim())
        pushUndo({
          message: `"${created.name}" creata.`,
          undo: async () => {
            await deleteStorageLocation(supabase, created.id)
            await reload()
          },
        })
      }
      await reload()
      onClose()
    } catch (cause) {
      setError(readableError(cause, 'Impossibile salvare la posizione.'))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Modal open title={location ? 'Modifica posizione' : 'Nuova posizione'} onClose={onClose} footer={(
      <>
        <Button variant="secondary" onClick={onClose}>Annulla</Button>
        <Button variant="primary" type="submit" form="hk-location-form" disabled={submitting || !name.trim()}>{location ? 'Salva' : 'Crea posizione'}</Button>
      </>
    )}>
      <form className="modal-form" id="hk-location-form" onSubmit={submit}>
        {error ? <div className="shell-alert error" role="alert">{error}</div> : null}
        <label className="form-field"><span>Nome</span><input required maxLength={120} value={name} onChange={(e) => setName(e.target.value)} placeholder="es. Magazzino piano -1" /></label>
      </form>
    </Modal>
  )
}

export function CatalogOrderModal({ propertyId, order, items, categories, onClose, reload }: {
  propertyId: string
  order: SupplierOrder
  items: InventoryItem[]
  categories: ItemCategory[]
  onClose: () => void
  reload: () => Promise<void>
}) {
  const [itemId, setItemId] = useState(order.item_id ?? (items.length === 0 ? NEW : ''))
  const [name, setName] = useState(order.item_description.slice(0, 160))
  const [categoryId, setCategoryId] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const pushUndo = useUndo()
  const ready = itemId === NEW ? Boolean(name.trim()) : Boolean(itemId)

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!ready) return
    setSubmitting(true)
    setError(null)
    let createdId: string | null = null
    try {
      if (itemId === NEW) {
        // Stock starts at 0: the quantity comes in when the order is stored.
        const created = await createInventoryItem(supabase, propertyId, {
          name: name.trim(),
          category_id: categoryId || null,
          stock_quantity: 0,
          reorder_threshold: 0,
          preferred_supplier_id: order.supplier_id,
        })
        createdId = created.id
      }
      const newItemId = createdId
      await setSupplierOrderProgress(supabase, order.id, { status: 'catalogato', item_id: newItemId ?? itemId, storage_location_id: null, storage_detail: '' })
      pushUndo({
        message: 'Ordine catalogato.',
        undo: async () => {
          await setSupplierOrderProgress(supabase, order.id, order)
          if (newItemId) await deleteInventoryItem(supabase, newItemId)
          await reload()
        },
      })
      await reload()
      onClose()
    } catch (cause) {
      // Don't leave a half-done item behind for the retry to duplicate.
      if (createdId) await deleteInventoryItem(supabase, createdId).catch(() => undefined)
      setError(cause instanceof Error ? cause.message : 'Impossibile catalogare l’ordine.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Modal open title="Cataloga ordine" onClose={onClose} footer={(
      <>
        <Button variant="secondary" onClick={onClose}>Annulla</Button>
        <Button variant="primary" type="submit" form="hk-catalog-form" disabled={submitting || !ready}>Cataloga</Button>
      </>
    )}>
      <form className="modal-form" id="hk-catalog-form" onSubmit={submit}>
        {error ? <div className="shell-alert error" role="alert">{error}</div> : null}
        <p style={{ margin: 0, fontSize: 13, color: 'var(--muted)' }}>{order.item_description} ×{order.quantity}</p>
        <label className="form-field"><span>Articolo</span>
          <Select id="hk-catalog-item" name="item" value={itemId} onChange={setItemId}>
            <option value="">— Seleziona —</option>
            <option value={NEW}>Crea nuovo articolo</option>
            {items.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
          </Select>
        </label>
        {itemId === NEW ? (
          <>
            <label className="form-field"><span>Nome articolo</span><input required maxLength={160} value={name} onChange={(e) => setName(e.target.value)} /></label>
            <label className="form-field"><span>Categoria</span>
              <Select id="hk-catalog-category" name="category" value={categoryId} onChange={setCategoryId}>
                <option value="">— Nessuna —</option>
                {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </Select>
            </label>
          </>
        ) : null}
      </form>
    </Modal>
  )
}

export function StoreOrderModal({ propertyId, order, locations, onClose, reload }: {
  propertyId: string
  order: SupplierOrder
  locations: StorageLocation[]
  onClose: () => void
  reload: () => Promise<void>
}) {
  const [locationId, setLocationId] = useState(locations.length === 0 ? NEW : '')
  const [newName, setNewName] = useState('')
  const [detail, setDetail] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const pushUndo = useUndo()
  const ready = locationId === NEW ? Boolean(newName.trim()) : Boolean(locationId)

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!ready) return
    setSubmitting(true)
    setError(null)
    let createdId: string | null = null
    try {
      if (locationId === NEW) createdId = (await createStorageLocation(supabase, propertyId, newName.trim())).id
      const newLocationId = createdId
      await setSupplierOrderProgress(supabase, order.id, { status: 'immagazzinato', item_id: order.item_id, storage_location_id: newLocationId ?? locationId, storage_detail: detail.trim() })
      pushUndo({
        message: 'Ordine immagazzinato, scorta aggiornata.',
        undo: async () => {
          await setSupplierOrderProgress(supabase, order.id, order)
          if (newLocationId) await deleteStorageLocation(supabase, newLocationId)
          await reload()
        },
      })
      await reload()
      onClose()
    } catch (cause) {
      if (createdId) await deleteStorageLocation(supabase, createdId).catch(() => undefined)
      setError(readableError(cause, 'Impossibile immagazzinare l’ordine.'))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Modal open title="Immagazzina ordine" onClose={onClose} footer={(
      <>
        <Button variant="secondary" onClick={onClose}>Annulla</Button>
        <Button variant="primary" type="submit" form="hk-store-form" disabled={submitting || !ready}>Immagazzina</Button>
      </>
    )}>
      <form className="modal-form" id="hk-store-form" onSubmit={submit}>
        {error ? <div className="shell-alert error" role="alert">{error}</div> : null}
        <p style={{ margin: 0, fontSize: 13, color: 'var(--muted)' }}>{order.item_description}: {order.quantity} in più nella scorta.</p>
        <label className="form-field"><span>Dove si trova</span>
          <Select id="hk-store-location" name="location" value={locationId} onChange={setLocationId}>
            <option value="">— Seleziona —</option>
            <option value={NEW}>Crea nuova posizione</option>
            {locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </Select>
        </label>
        {locationId === NEW ? (
          <label className="form-field"><span>Nome posizione</span><input required maxLength={120} value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="es. Magazzino piano -1" /></label>
        ) : null}
        <label className="form-field"><span>Dettaglio (opzionale)</span><input maxLength={200} value={detail} onChange={(e) => setDetail(e.target.value)} placeholder="es. Scaffale B, ripiano 2" /></label>
      </form>
    </Modal>
  )
}
