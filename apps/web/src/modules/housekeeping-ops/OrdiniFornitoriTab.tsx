import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { Button, Modal } from '@homisuite/ui'
import { Mail, Pencil, Phone, Plus, RotateCcw, Trash2 } from 'lucide-react'
import { Select } from '../../components/Select'
import { useConfirm } from '../../components/ConfirmDialog'
import { supabase } from '../../core/client'
import {
  createInventoryItem,
  createSupplier,
  createSupplierOrder,
  deleteSupplierOrder,
  listInventoryItems,
  listSupplierOrders,
  listSuppliers,
  subscribeToInventoryItems,
  subscribeToSupplierOrders,
  subscribeToSuppliers,
  updateInventoryItem,
  updateSupplier,
  updateSupplierOrder,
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

// richiesto -> ordinato -> ricevuto; used both to advance ("Segna
// ordinato"/"Segna ricevuto") and, reversed, to undo a status set by mistake.
const PREVIOUS_STATUS: Record<SupplierOrderStatus, SupplierOrderStatus | null> = {
  richiesto: null,
  ordinato: 'richiesto',
  ricevuto: 'ordinato',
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
  const [supplierModal, setSupplierModal] = useState<Supplier | 'new' | null>(null)
  const [itemModal, setItemModal] = useState<InventoryItem | 'new' | null>(null)
  const [orderModal, setOrderModal] = useState<SupplierOrder | InventoryItem | 'new' | null>(null)
  const [confirmDialog, confirm] = useConfirm()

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

  const supplierOf = (id: string) => suppliers.find((s) => s.id === id)
  const supplierName = (id: string) => supplierOf(id)?.name ?? '—'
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

  async function onDeleteOrder(order: SupplierOrder) {
    const confirmed = await confirm({
      title: 'Eliminare l’ordine?',
      description: `L’ordine presso ${supplierName(order.supplier_id)} verrà eliminato.`,
      confirmLabel: 'Elimina',
    })
    if (!confirmed) return
    await withRowError(order.id, () => deleteSupplierOrder(supabase, order.id))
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
              <h2 style={{ margin: 0, fontSize: 15, flex: 1 }}>Articoli e scorte</h2>
              {canManage ? <Button variant="secondary" onClick={() => setItemModal('new')}><Plus size={15} /> Nuovo articolo</Button> : null}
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
                            {canManage ? (
                              <div style={{ display: 'flex', gap: 4, justifyContent: 'flex-end' }}>
                                {low ? <Button variant="secondary" onClick={() => setOrderModal(item)}>Crea ordine</Button> : null}
                                <button type="button" className="dining-activity-btn" title="Modifica articolo" aria-label={`Modifica ${item.name}`} onClick={() => setItemModal(item)}><Pencil size={15} /></button>
                              </div>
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
            <h2 style={{ margin: 0, fontSize: 15, flex: 1 }}>Ordini</h2>
            {canManage ? <Button variant="primary" onClick={() => setOrderModal('new')}><Plus size={15} /> Nuovo ordine</Button> : null}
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
                    const supplier = supplierOf(order.supplier_id)
                    const next: SupplierOrderStatus | null = order.status === 'richiesto' ? 'ordinato' : order.status === 'ordinato' ? 'ricevuto' : null
                    const previous = PREVIOUS_STATUS[order.status]
                    return (
                      <tr key={order.id}>
                        <td>{supplierName(order.supplier_id)}</td>
                        <td>{order.item_description} ×{order.quantity}</td>
                        <td><span className={`hk-pill ${order.status === 'richiesto' ? 'priority-media' : order.status === 'ordinato' ? 'status-in_progress' : 'status-cleaned'}`}>{SUPPLIER_ORDER_STATUS_LABELS[order.status]}</span></td>
                        <td>{formatDate(order.order_date)}</td>
                        <td>{formatEuro(order.total_amount)}</td>
                        <td>
                          <div style={{ display: 'flex', gap: 4, alignItems: 'center', justifyContent: 'flex-end' }}>
                            {supplier?.phone ? (
                              <a className="dining-activity-btn" href={`tel:${supplier.phone}`} title={`Chiama ${supplier.name}`} aria-label={`Chiama ${supplier.name}`}><Phone size={15} /></a>
                            ) : null}
                            {supplier?.email ? (
                              <a className="dining-activity-btn" href={`mailto:${supplier.email}`} title={`Scrivi a ${supplier.name}`} aria-label={`Scrivi a ${supplier.name}`}><Mail size={15} /></a>
                            ) : null}
                            {canManage ? (
                              <>
                                {previous ? (
                                  <button
                                    type="button"
                                    className="dining-activity-btn"
                                    title={`Annulla, torna a "${SUPPLIER_ORDER_STATUS_LABELS[previous]}"`}
                                    aria-label="Annulla stato"
                                    disabled={disabled}
                                    onClick={() => void withRowError(order.id, () => updateSupplierOrderStatus(supabase, order.id, previous))}
                                  ><RotateCcw size={15} /></button>
                                ) : null}
                                {next ? (
                                  <Button variant="secondary" disabled={disabled} onClick={() => void withRowError(order.id, () => updateSupplierOrderStatus(supabase, order.id, next))}>
                                    {next === 'ordinato' ? 'Segna ordinato' : 'Segna ricevuto'}
                                  </Button>
                                ) : null}
                                <button type="button" className="dining-activity-btn" title="Modifica ordine" aria-label="Modifica ordine" onClick={() => setOrderModal(order)}><Pencil size={15} /></button>
                                <button type="button" className="dining-activity-btn" title="Elimina ordine" aria-label="Elimina ordine" onClick={() => void onDeleteOrder(order)}><Trash2 size={15} /></button>
                              </>
                            ) : null}
                          </div>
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
            <h2 style={{ margin: 0, fontSize: 15, flex: 1 }}>Fornitori</h2>
            {canManage ? <Button variant="secondary" onClick={() => setSupplierModal('new')}><Plus size={15} /> Nuovo fornitore</Button> : null}
          </div>
          {suppliers.length === 0 ? (
            <p style={{ padding: 20, color: 'var(--muted)', fontSize: 13 }}>Nessun fornitore censito.</p>
          ) : (
            <div className="dining-grid-wrap">
              <table className="dining-dense">
                <thead><tr><th>Nome</th><th>Categoria</th><th>Contatto</th><th>Telefono</th><th>Email</th><th>Stato</th><th></th></tr></thead>
                <tbody>
                  {suppliers.map((supplier) => (
                    <tr key={supplier.id}>
                      <td>{supplier.name}</td>
                      <td>{supplier.category ?? '—'}</td>
                      <td>{supplier.contact_name ?? '—'}</td>
                      <td>{supplier.phone ?? '—'}</td>
                      <td>{supplier.email ?? '—'}</td>
                      <td><span className={`hk-pill ${supplier.active ? 'status-cleaned' : 'status-to_clean'}`}>{supplier.active ? 'Attivo' : 'Inattivo'}</span></td>
                      <td>
                        {canManage ? (
                          <div style={{ display: 'flex', gap: 4, justifyContent: 'flex-end' }}>
                            {supplier.phone ? <a className="dining-activity-btn" href={`tel:${supplier.phone}`} title={`Chiama ${supplier.name}`} aria-label={`Chiama ${supplier.name}`}><Phone size={15} /></a> : null}
                            {supplier.email ? <a className="dining-activity-btn" href={`mailto:${supplier.email}`} title={`Scrivi a ${supplier.name}`} aria-label={`Scrivi a ${supplier.name}`}><Mail size={15} /></a> : null}
                            <button type="button" className="dining-activity-btn" title="Modifica fornitore" aria-label={`Modifica ${supplier.name}`} onClick={() => setSupplierModal(supplier)}><Pencil size={15} /></button>
                          </div>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : null}

      {supplierModal ? (
        <SupplierModal
          propertyId={propertyId}
          supplier={supplierModal === 'new' ? null : supplierModal}
          onClose={() => setSupplierModal(null)}
          onSaved={() => { setSupplierModal(null); void load() }}
        />
      ) : null}
      {itemModal ? (
        <InventoryItemModal
          propertyId={propertyId}
          suppliers={suppliers}
          item={itemModal === 'new' ? null : itemModal}
          onClose={() => setItemModal(null)}
          onSaved={() => { setItemModal(null); void load() }}
        />
      ) : null}
      {orderModal ? (
        <OrderModal
          propertyId={propertyId}
          suppliers={suppliers}
          items={items}
          order={orderModal !== 'new' && 'status' in orderModal ? orderModal : null}
          fromItem={orderModal !== 'new' && !('status' in orderModal) ? orderModal : null}
          onClose={() => setOrderModal(null)}
          onSaved={() => { setOrderModal(null); void load() }}
        />
      ) : null}
      {confirmDialog}
    </div>
  )
}

function SupplierModal({ propertyId, supplier, onClose, onSaved }: {
  propertyId: string
  supplier: Supplier | null
  onClose: () => void
  onSaved: () => void
}) {
  const [name, setName] = useState(supplier?.name ?? '')
  const [category, setCategory] = useState(supplier?.category ?? '')
  const [contactName, setContactName] = useState(supplier?.contact_name ?? '')
  const [phone, setPhone] = useState(supplier?.phone ?? '')
  const [email, setEmail] = useState(supplier?.email ?? '')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!name.trim()) return
    setSubmitting(true)
    setError(null)
    const input = {
      name: name.trim(),
      category: category.trim() || null,
      contact_name: contactName.trim() || null,
      phone: phone.trim() || null,
      email: email.trim() || null,
    }
    try {
      if (supplier) {
        await updateSupplier(supabase, supplier.id, input)
      } else {
        await createSupplier(supabase, propertyId, input)
      }
      onSaved()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Impossibile salvare il fornitore.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Modal open title={supplier ? 'Modifica fornitore' : 'Nuovo fornitore'} onClose={onClose} footer={(
      <>
        <Button variant="secondary" onClick={onClose}>Annulla</Button>
        <Button variant="primary" type="submit" form="hk-supplier-form" disabled={submitting || !name.trim()}>{supplier ? 'Salva' : 'Crea fornitore'}</Button>
      </>
    )}>
      <form className="modal-form" id="hk-supplier-form" onSubmit={submit}>
        {error ? <div className="shell-alert error" role="alert">{error}</div> : null}
        <label className="form-field"><span>Nome</span><input required maxLength={160} value={name} onChange={(e) => setName(e.target.value)} /></label>
        <label className="form-field"><span>Categoria</span><input maxLength={80} value={category} onChange={(e) => setCategory(e.target.value)} placeholder="es. Biancheria" /></label>
        <label className="form-field"><span>Referente</span><input maxLength={160} value={contactName} onChange={(e) => setContactName(e.target.value)} /></label>
        <div className="dining-field-grid">
          <label className="form-field"><span>Telefono</span><input maxLength={40} value={phone} onChange={(e) => setPhone(e.target.value)} /></label>
          <label className="form-field"><span>Email</span><input type="email" maxLength={160} value={email} onChange={(e) => setEmail(e.target.value)} /></label>
        </div>
      </form>
    </Modal>
  )
}

function InventoryItemModal({ propertyId, suppliers, item, onClose, onSaved }: {
  propertyId: string
  suppliers: Supplier[]
  item: InventoryItem | null
  onClose: () => void
  onSaved: () => void
}) {
  const [name, setName] = useState(item?.name ?? '')
  const [category, setCategory] = useState(item?.category ?? '')
  const [stock, setStock] = useState(String(item?.stock_quantity ?? 0))
  const [threshold, setThreshold] = useState(String(item?.reorder_threshold ?? 0))
  const [supplierId, setSupplierId] = useState(item?.preferred_supplier_id ?? '')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!name.trim()) return
    setSubmitting(true)
    setError(null)
    const input = {
      name: name.trim(),
      category: category.trim() || null,
      stock_quantity: Number(stock) || 0,
      reorder_threshold: Number(threshold) || 0,
      preferred_supplier_id: supplierId || null,
    }
    try {
      if (item) {
        await updateInventoryItem(supabase, item.id, input)
      } else {
        await createInventoryItem(supabase, propertyId, input)
      }
      onSaved()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Impossibile salvare l\u2019articolo.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Modal open title={item ? 'Modifica articolo' : 'Nuovo articolo'} onClose={onClose} footer={(
      <>
        <Button variant="secondary" onClick={onClose}>Annulla</Button>
        <Button variant="primary" type="submit" form="hk-item-form" disabled={submitting || !name.trim()}>{item ? 'Salva' : 'Crea articolo'}</Button>
      </>
    )}>
      <form className="modal-form" id="hk-item-form" onSubmit={submit}>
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

function OrderModal({ propertyId, suppliers, items, order, fromItem, onClose, onSaved }: {
  propertyId: string
  suppliers: Supplier[]
  items: InventoryItem[]
  order: SupplierOrder | null
  fromItem: InventoryItem | null
  onClose: () => void
  onSaved: () => void
}) {
  const [itemId, setItemId] = useState(order?.item_id ?? fromItem?.id ?? '')
  const [description, setDescription] = useState(order?.item_description ?? fromItem?.name ?? '')
  const [supplierId, setSupplierId] = useState(order?.supplier_id ?? fromItem?.preferred_supplier_id ?? '')
  const [quantity, setQuantity] = useState(String(order?.quantity ?? 1))
  const [totalAmount, setTotalAmount] = useState(order?.total_amount != null ? String(order.total_amount) : '')
  const [note, setNote] = useState(order?.note ?? '')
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
      if (order) {
        await updateSupplierOrder(supabase, order.id, {
          supplier_id: supplierId,
          item_id: itemId || null,
          item_description: description.trim(),
          quantity: Number(quantity) || 1,
          total_amount: totalAmount ? Number(totalAmount) : null,
          note: note.trim(),
        })
      } else {
        await createSupplierOrder(supabase, propertyId, {
          supplier_id: supplierId,
          item_id: itemId || null,
          item_description: description.trim(),
          quantity: Number(quantity) || 1,
          order_date: new Date().toISOString().slice(0, 10),
          total_amount: totalAmount ? Number(totalAmount) : null,
          note: note.trim(),
        })
      }
      onSaved()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Impossibile salvare l\u2019ordine.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Modal open title={order ? 'Modifica ordine' : 'Nuovo ordine'} onClose={onClose} footer={(
      <>
        <Button variant="secondary" onClick={onClose}>Annulla</Button>
        <Button variant="primary" type="submit" form="hk-order-form" disabled={submitting || !description.trim() || !supplierId}>{order ? 'Salva' : 'Crea ordine'}</Button>
      </>
    )}>
      <form className="modal-form" id="hk-order-form" onSubmit={submit}>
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
