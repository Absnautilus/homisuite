import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { Button, Modal } from '@homisuite/ui'
import { Plus } from 'lucide-react'
import { Select } from '../../components/Select'
import { supabase } from '../../core/client'
import {
  createInventoryItem,
  createSupplier,
  createSupplierOrder,
  listInventoryItems,
  listSupplierOrders,
  listSuppliers,
  subscribeToInventoryItems,
  subscribeToSupplierOrders,
  subscribeToSuppliers,
  updateSupplierOrderStatus,
} from './api'
import { SUPPLIER_ORDER_STATUS_LABELS, type InventoryItem, type Supplier, type SupplierOrder, type SupplierOrderStatus } from './types'

function formatEuro(value: number | null): string {
  if (value == null) return '—'
  return `€ ${value.toLocaleString('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

function formatDate(iso: string): string {
  return new Intl.DateTimeFormat('it-IT', { day: 'numeric', month: 'short' }).format(new Date(iso))
}

interface OrdiniFornitoriTabProps {
  propertyId: string
  canManage: boolean
  subtab: string
}

export function OrdiniFornitoriTab({ propertyId, canManage, subtab }: OrdiniFornitoriTabProps) {
  const [suppliers, setSuppliers] = useState<Supplier[]>([])
  const [items, setItems] = useState<InventoryItem[]>([])
  const [orders, setOrders] = useState<SupplierOrder[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [rowError, setRowError] = useState<string | null>(null)
  const [savingId, setSavingId] = useState<string | null>(null)
  const [addSupplierOpen, setAddSupplierOpen] = useState(false)
  const [addItemOpen, setAddItemOpen] = useState(false)
  const [orderDraftItem, setOrderDraftItem] = useState<InventoryItem | 'new' | null>(null)

  const load = useCallback(async () => {
    try {
      setError(null)
      const [nextSuppliers, nextItems, nextOrders] = await Promise.all([
        listSuppliers(supabase, propertyId),
        listInventoryItems(supabase, propertyId),
        listSupplierOrders(supabase, propertyId),
      ])
      setSuppliers(nextSuppliers)
      setItems(nextItems)
      setOrders(nextOrders)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Impossibile caricare Ordini e fornitori.')
    } finally {
      setLoading(false)
    }
  }, [propertyId])

  useEffect(() => { void load() }, [load])
  useEffect(() => subscribeToSuppliers(supabase, propertyId, () => void load()), [propertyId, load])
  useEffect(() => subscribeToInventoryItems(supabase, propertyId, () => void load()), [propertyId, load])
  useEffect(() => subscribeToSupplierOrders(supabase, propertyId, () => void load()), [propertyId, load])

  const supplierName = (id: string) => suppliers.find((s) => s.id === id)?.name ?? '—'
  const lowStockCount = useMemo(() => items.filter((i) => i.stock_quantity <= i.reorder_threshold).length, [items])

  async function withRowError(id: string, action: () => Promise<void>) {
    setRowError(null)
    setSavingId(id)
    try {
      await action()
    } catch (cause) {
      setRowError(cause instanceof Error ? cause.message : 'Operazione non riuscita.')
      await load()
    } finally {
      setSavingId(null)
    }
  }

  if (loading) return <p style={{ padding: 20, color: 'var(--muted)', fontSize: 13 }}>Caricamento…</p>

  return (
    <div className="page-stack">
      {error ? <div className="shell-alert error" role="alert">{error}</div> : null}
      {rowError ? <div className="shell-alert error" role="alert">{rowError}</div> : null}

      {subtab === 'scorte' ? (
        <>
          <div className="hk-stat-row">
            <div className="hk-stat tone-amber"><span className="n">{lowStockCount}</span><span className="l">Sotto scorta</span></div>
            <div className="hk-stat"><span className="n">{items.length}</span><span className="l">Articoli totali</span></div>
          </div>
          <div className="shell-card">
            <div className="dining-grid-toolbar">
              <h2 style={{ margin: 0, fontSize: 15 }}>Articoli e scorte</h2>
              {canManage ? <Button variant="secondary" onClick={() => setAddItemOpen(true)}><Plus size={15} /> Nuovo articolo</Button> : null}
            </div>
            {items.length === 0 ? (
              <p style={{ padding: 20, color: 'var(--muted)', fontSize: 13 }}>Nessun articolo censito.</p>
            ) : (
              <div className="dining-grid-wrap">
                <table className="dining-dense">
                  <thead><tr><th>Articolo</th><th>Categoria</th><th>Scorta</th><th>Soglia riordino</th><th>Fornitore preferito</th><th>Stato</th><th></th></tr></thead>
                  <tbody>
                    {items.map((item) => {
                      const low = item.stock_quantity <= item.reorder_threshold
                      return (
                        <tr key={item.id}>
                          <td>{item.name}</td>
                          <td>{item.category ?? '—'}</td>
                          <td>{item.stock_quantity}</td>
                          <td>{item.reorder_threshold}</td>
                          <td>{item.preferred_supplier_id ? supplierName(item.preferred_supplier_id) : '—'}</td>
                          <td><span className={`hk-pill ${low ? 'priority-urgente' : 'status-cleaned'}`}>{low ? 'Sotto scorta' : 'OK'}</span></td>
                          <td>
                            {canManage && low ? (
                              <Button variant="secondary" onClick={() => setOrderDraftItem(item)}>Crea ordine</Button>
                            ) : <span style={{ color: 'var(--muted)', fontSize: 12 }}>—</span>}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      ) : null}

      {subtab === 'ordini' ? (
        <div className="shell-card">
          <div className="dining-grid-toolbar">
            <h2 style={{ margin: 0, fontSize: 15 }}>Ordini</h2>
            {canManage ? <Button variant="primary" onClick={() => setOrderDraftItem('new')}><Plus size={15} /> Nuovo ordine</Button> : null}
          </div>
          {orders.length === 0 ? (
            <p style={{ padding: 20, color: 'var(--muted)', fontSize: 13 }}>Nessun ordine registrato.</p>
          ) : (
            <div className="dining-grid-wrap">
              <table className="dining-dense">
                <thead><tr><th>Fornitore</th><th>Articoli</th><th>Stato</th><th>Data</th><th>Totale</th><th></th></tr></thead>
                <tbody>
                  {orders.map((order) => {
                    const disabled = savingId === order.id
                    const next: SupplierOrderStatus | null = order.status === 'richiesto' ? 'ordinato' : order.status === 'ordinato' ? 'ricevuto' : null
                    return (
                      <tr key={order.id}>
                        <td>{supplierName(order.supplier_id)}</td>
                        <td>{order.item_description} ×{order.quantity}</td>
                        <td><span className={`hk-pill ${order.status === 'richiesto' ? 'priority-media' : order.status === 'ordinato' ? 'status-in_progress' : 'status-cleaned'}`}>{SUPPLIER_ORDER_STATUS_LABELS[order.status]}</span></td>
                        <td>{formatDate(order.order_date)}</td>
                        <td>{formatEuro(order.total_amount)}</td>
                        <td>
                          {canManage && next ? (
                            <Button variant="secondary" disabled={disabled} onClick={() => void withRowError(order.id, () => updateSupplierOrderStatus(supabase, order.id, next))}>
                              {next === 'ordinato' ? 'Segna ordinato' : 'Segna ricevuto'}
                            </Button>
                          ) : <span style={{ color: 'var(--muted)', fontSize: 12 }}>—</span>}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : null}

      {subtab === 'anagrafica' ? (
        <div className="shell-card">
          <div className="dining-grid-toolbar">
            <h2 style={{ margin: 0, fontSize: 15 }}>Fornitori</h2>
            {canManage ? <Button variant="secondary" onClick={() => setAddSupplierOpen(true)}><Plus size={15} /> Nuovo fornitore</Button> : null}
          </div>
          {suppliers.length === 0 ? (
            <p style={{ padding: 20, color: 'var(--muted)', fontSize: 13 }}>Nessun fornitore censito.</p>
          ) : (
            <div className="dining-grid-wrap">
              <table className="dining-dense">
                <thead><tr><th>Nome</th><th>Categoria</th><th>Contatto</th><th>Telefono</th><th>Stato</th></tr></thead>
                <tbody>
                  {suppliers.map((supplier) => (
                    <tr key={supplier.id}>
                      <td>{supplier.name}</td>
                      <td>{supplier.category ?? '—'}</td>
                      <td>{supplier.contact_name ?? '—'}</td>
                      <td>{supplier.phone ?? '—'}</td>
                      <td><span className={`hk-pill ${supplier.active ? 'status-cleaned' : 'status-to_clean'}`}>{supplier.active ? 'Attivo' : 'Inattivo'}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : null}

      {addSupplierOpen ? (
        <AddSupplierModal propertyId={propertyId} onClose={() => setAddSupplierOpen(false)} onCreated={() => { setAddSupplierOpen(false); void load() }} />
      ) : null}
      {addItemOpen ? (
        <AddInventoryItemModal propertyId={propertyId} suppliers={suppliers} onClose={() => setAddItemOpen(false)} onCreated={() => { setAddItemOpen(false); void load() }} />
      ) : null}
      {orderDraftItem ? (
        <CreateOrderModal
          propertyId={propertyId}
          suppliers={suppliers}
          items={items}
          fromItem={orderDraftItem === 'new' ? null : orderDraftItem}
          onClose={() => setOrderDraftItem(null)}
          onCreated={() => { setOrderDraftItem(null); void load() }}
        />
      ) : null}
    </div>
  )
}

function AddSupplierModal({ propertyId, onClose, onCreated }: { propertyId: string; onClose: () => void; onCreated: () => void }) {
  const [name, setName] = useState('')
  const [category, setCategory] = useState('')
  const [contactName, setContactName] = useState('')
  const [phone, setPhone] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!name.trim()) return
    setSubmitting(true)
    setError(null)
    try {
      await createSupplier(supabase, propertyId, {
        name: name.trim(),
        category: category.trim() || null,
        contact_name: contactName.trim() || null,
        phone: phone.trim() || null,
      })
      onCreated()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Impossibile creare il fornitore.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Modal open title="Nuovo fornitore" onClose={onClose} footer={(
      <>
        <Button variant="secondary" onClick={onClose}>Annulla</Button>
        <Button variant="primary" type="submit" form="hk-add-supplier-form" disabled={submitting || !name.trim()}>Crea fornitore</Button>
      </>
    )}>
      <form className="modal-form" id="hk-add-supplier-form" onSubmit={submit}>
        {error ? <div className="shell-alert error" role="alert">{error}</div> : null}
        <label className="form-field"><span>Nome</span><input required maxLength={160} value={name} onChange={(e) => setName(e.target.value)} /></label>
        <label className="form-field"><span>Categoria</span><input maxLength={80} value={category} onChange={(e) => setCategory(e.target.value)} placeholder="es. Biancheria" /></label>
        <label className="form-field"><span>Referente</span><input maxLength={160} value={contactName} onChange={(e) => setContactName(e.target.value)} /></label>
        <label className="form-field"><span>Telefono</span><input maxLength={40} value={phone} onChange={(e) => setPhone(e.target.value)} /></label>
      </form>
    </Modal>
  )
}

function AddInventoryItemModal({ propertyId, suppliers, onClose, onCreated }: { propertyId: string; suppliers: Supplier[]; onClose: () => void; onCreated: () => void }) {
  const [name, setName] = useState('')
  const [category, setCategory] = useState('')
  const [stock, setStock] = useState('0')
  const [threshold, setThreshold] = useState('0')
  const [supplierId, setSupplierId] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!name.trim()) return
    setSubmitting(true)
    setError(null)
    try {
      await createInventoryItem(supabase, propertyId, {
        name: name.trim(),
        category: category.trim() || null,
        stock_quantity: Number(stock) || 0,
        reorder_threshold: Number(threshold) || 0,
        preferred_supplier_id: supplierId || null,
      })
      onCreated()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Impossibile creare l\u2019articolo.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Modal open title="Nuovo articolo" onClose={onClose} footer={(
      <>
        <Button variant="secondary" onClick={onClose}>Annulla</Button>
        <Button variant="primary" type="submit" form="hk-add-item-form" disabled={submitting || !name.trim()}>Crea articolo</Button>
      </>
    )}>
      <form className="modal-form" id="hk-add-item-form" onSubmit={submit}>
        {error ? <div className="shell-alert error" role="alert">{error}</div> : null}
        <label className="form-field"><span>Nome</span><input required maxLength={160} value={name} onChange={(e) => setName(e.target.value)} /></label>
        <label className="form-field"><span>Categoria</span><input maxLength={80} value={category} onChange={(e) => setCategory(e.target.value)} placeholder="es. Amenities" /></label>
        <div className="dining-field-grid">
          <label className="form-field"><span>Scorta attuale</span><input type="number" min={0} value={stock} onChange={(e) => setStock(e.target.value)} /></label>
          <label className="form-field"><span>Soglia riordino</span><input type="number" min={0} value={threshold} onChange={(e) => setThreshold(e.target.value)} /></label>
        </div>
        <label className="form-field"><span>Fornitore preferito</span>
          <Select id="hk-item-supplier" name="supplier" value={supplierId} onChange={setSupplierId}>
            <option value="">— Nessuno —</option>
            {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </Select>
        </label>
      </form>
    </Modal>
  )
}

function CreateOrderModal({ propertyId, suppliers, items, fromItem, onClose, onCreated }: {
  propertyId: string
  suppliers: Supplier[]
  items: InventoryItem[]
  fromItem: InventoryItem | null
  onClose: () => void
  onCreated: () => void
}) {
  const [itemId, setItemId] = useState(fromItem?.id ?? '')
  const [description, setDescription] = useState(fromItem?.name ?? '')
  const [supplierId, setSupplierId] = useState(fromItem?.preferred_supplier_id ?? '')
  const [quantity, setQuantity] = useState('1')
  const [totalAmount, setTotalAmount] = useState('')
  const [note, setNote] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  function pickItem(id: string) {
    setItemId(id)
    const item = items.find((i) => i.id === id)
    if (item) {
      setDescription(item.name)
      if (item.preferred_supplier_id) setSupplierId(item.preferred_supplier_id)
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!description.trim() || !supplierId) return
    setSubmitting(true)
    setError(null)
    try {
      await createSupplierOrder(supabase, propertyId, {
        supplier_id: supplierId,
        item_id: itemId || null,
        item_description: description.trim(),
        quantity: Number(quantity) || 1,
        order_date: new Date().toISOString().slice(0, 10),
        total_amount: totalAmount ? Number(totalAmount) : null,
        note: note.trim(),
      })
      onCreated()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Impossibile creare l\u2019ordine.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Modal open title="Nuovo ordine" onClose={onClose} footer={(
      <>
        <Button variant="secondary" onClick={onClose}>Annulla</Button>
        <Button variant="primary" type="submit" form="hk-create-order-form" disabled={submitting || !description.trim() || !supplierId}>Crea ordine</Button>
      </>
    )}>
      <form className="modal-form" id="hk-create-order-form" onSubmit={submit}>
        {error ? <div className="shell-alert error" role="alert">{error}</div> : null}
        {items.length > 0 ? (
          <label className="form-field"><span>Articolo censito (opzionale)</span>
            <Select id="hk-order-item" name="item" value={itemId} onChange={pickItem}>
              <option value="">— Nessuno, descrizione libera —</option>
              {items.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
            </Select>
          </label>
        ) : null}
        <label className="form-field"><span>Descrizione</span><input required maxLength={200} value={description} onChange={(e) => setDescription(e.target.value)} /></label>
        <label className="form-field"><span>Fornitore</span>
          <Select id="hk-order-supplier" name="supplier" value={supplierId} onChange={setSupplierId}>
            <option value="">— Seleziona —</option>
            {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </Select>
        </label>
        <div className="dining-field-grid">
          <label className="form-field"><span>Quantità</span><input type="number" min={1} value={quantity} onChange={(e) => setQuantity(e.target.value)} /></label>
          <label className="form-field"><span>Totale (€)</span><input type="number" min={0} step="0.01" value={totalAmount} onChange={(e) => setTotalAmount(e.target.value)} /></label>
        </div>
        <label className="form-field"><span>Note</span><textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} rows={2} /></label>
      </form>
    </Modal>
  )
}
