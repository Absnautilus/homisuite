import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { Button, Modal, Toast, useUndo } from '@homisuite/ui'
import { ArrowDown, ArrowUp, Mail, PackageCheck, Pencil, Phone, Plus, RotateCcw, Send, ShoppingCart, Tag, Trash2, Warehouse, type LucideIcon } from 'lucide-react'
import { FullscreenableCard } from '../../components/FullscreenableCard'
import { Select } from '../../components/Select'
import { useConfirm } from '../../components/ConfirmDialog'
import { supabase } from '../../core/client'
import { AttachmentsSection } from './AttachmentsSection'
import { CatalogOrderModal, MagazzinoPanel, NEW, readableError, StoreOrderModal } from './MagazzinoPanel'
import { itemPosition, lastOrderPosition, nextOrderStatus, positionLabel, previousOrderProgress, SUPPLIER_ORDER_STATUS_PILL } from './orderFlow'
import { loadMailbox } from '../smart-inbox/api'
import type { Mailbox } from '../smart-inbox/types'
import { SupplierMailModal } from './SupplierMailModal'
import { supplierMail, supplierMailto } from './supplierMail'
import {
  createInventoryItem,
  createItemCategory,
  createStorageLocation,
  createSupplier,
  createSupplierOrder,
  deleteInventoryItem,
  deleteItemCategory,
  deleteStorageLocation,
  deleteSupplierOrder,
  listInventoryItems,
  listItemCategories,
  listStorageLocations,
  listSupplierOrders,
  listSuppliers,
  restoreSupplierOrder,
  setSupplierOrderProgress,
  subscribeToInventoryItems,
  subscribeToItemCategories,
  subscribeToStorageLocations,
  subscribeToSupplierOrders,
  subscribeToSuppliers,
  updateInventoryItem,
  updateItemCategory,
  updateSupplier,
  updateSupplierOrder,
  type SupplierOrderProgress,
} from './api'
import { SUPPLIER_ORDER_STATUS_LABELS, type InventoryItem, type ItemCategory, type StorageLocation, type Supplier, type SupplierOrder } from './types'

function formatEuro(value: number | null): string {
  if (value == null) return '—'
  return `€ ${value.toLocaleString('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

function formatDate(iso: string): string {
  return new Intl.DateTimeFormat('it-IT', { day: 'numeric', month: 'short' }).format(new Date(iso))
}

const NEXT_STEP_LABELS: Record<SupplierOrder['status'], string> = {
  richiesto: '',
  ordinato: 'Segna ordinato',
  consegnato: 'Segna consegnato',
  catalogato: 'Cataloga',
  immagazzinato: 'Immagazzina',
}

const NEXT_STEP_ICONS: Record<SupplierOrder['status'], LucideIcon> = {
  richiesto: Send,
  ordinato: Send,
  consegnato: PackageCheck,
  catalogato: Tag,
  immagazzinato: Warehouse,
}

interface OrdiniFornitoriTabProps {
  propertyId: string
  propertyName: string
  canManage: boolean
  subtab: string
}

export function OrdiniFornitoriTab({ propertyId, propertyName, canManage, subtab }: OrdiniFornitoriTabProps) {
  const [suppliers, setSuppliers] = useState<Supplier[]>([])
  const [items, setItems] = useState<InventoryItem[]>([])
  const [orders, setOrders] = useState<SupplierOrder[]>([])
  const [categories, setCategories] = useState<ItemCategory[]>([])
  const [locations, setLocations] = useState<StorageLocation[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [rowError, setRowError] = useState<string | null>(null)
  const [savingId, setSavingId] = useState<string | null>(null)
  const [supplierModal, setSupplierModal] = useState<Supplier | 'new' | null>(null)
  const [itemModal, setItemModal] = useState<InventoryItem | 'new' | null>(null)
  const [orderModal, setOrderModal] = useState<SupplierOrder | InventoryItem | 'new' | null>(null)
  const [catalogOrder, setCatalogOrder] = useState<SupplierOrder | null>(null)
  const [storeOrder, setStoreOrder] = useState<SupplierOrder | null>(null)
  const [mailbox, setMailbox] = useState<Mailbox | null>(null)
  const [mail, setMail] = useState<{ supplierId: string | null; itemName: string | null } | null>(null)
  const [sent, setSent] = useState({ open: false, to: '' })
  const [confirmDialog, confirm] = useConfirm()
  const pushUndo = useUndo()

  const load = useCallback(async () => {
    try {
      setError(null)
      const [nextSuppliers, nextItems, nextOrders, nextCategories, nextLocations] = await Promise.all([
        listSuppliers(supabase, propertyId),
        listInventoryItems(supabase, propertyId),
        listSupplierOrders(supabase, propertyId),
        listItemCategories(supabase, propertyId),
        listStorageLocations(supabase, propertyId),
      ])
      setSuppliers(nextSuppliers)
      setItems(nextItems)
      setOrders(nextOrders)
      setCategories(nextCategories)
      setLocations(nextLocations)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Impossibile caricare Ordini e fornitori.')
    } finally {
      setLoading(false)
    }
  }, [propertyId])

  // Null without a connected mailbox or without access to Smart Inbox: the
  // mail icons then open the user's own mail program instead.
  const refreshMailbox = useCallback(async () => {
    setMailbox(await loadMailbox(supabase, propertyId).catch(() => null))
  }, [propertyId])

  useEffect(() => { void load() }, [load])
  useEffect(() => { void refreshMailbox() }, [refreshMailbox])
  useEffect(() => {
    if (!sent.open) return
    const timer = setTimeout(() => setSent({ ...sent, open: false }), 5000)
    return () => clearTimeout(timer)
  }, [sent])
  useEffect(() => subscribeToSuppliers(supabase, propertyId, () => void load()), [propertyId, load])
  useEffect(() => subscribeToInventoryItems(supabase, propertyId, () => void load()), [propertyId, load])
  useEffect(() => subscribeToSupplierOrders(supabase, propertyId, () => void load()), [propertyId, load])
  useEffect(() => subscribeToStorageLocations(supabase, propertyId, () => void load()), [propertyId, load])
  useEffect(() => subscribeToItemCategories(supabase, propertyId, () => void load()), [propertyId, load])

  const supplierOf = (id: string) => suppliers.find((s) => s.id === id)
  const supplierName = (id: string) => supplierOf(id)?.name ?? '—'
  const categoryName = (id: string | null) => (id ? categories.find((c) => c.id === id)?.name ?? '—' : '—')
  const lowStockCount = useMemo(() => items.filter((i) => i.stock_quantity <= i.reorder_threshold).length, [items])

  const reachableSuppliers = suppliers.filter((s) => s.email?.trim())
  const canSendMail = canManage && mailbox?.status === 'connected' && reachableSuppliers.length > 0

  function mailButton(supplier: Supplier | null, itemName: string | null, label: string) {
    const to = supplier?.email?.trim() ? supplier : null
    const title = to ? `Scrivi a ${to.name}` : 'Scrivi una mail d\u2019ordine (destinatario da inserire)'
    if (canSendMail) {
      return <button type="button" className="dining-activity-btn" title={title} aria-label={label} onClick={() => setMail({ supplierId: to?.id ?? null, itemName })}><Mail size={15} /></button>
    }
    return <a className="dining-activity-btn" href={supplierMailto(supplier, supplierMail({ itemName }, supplier, propertyName))} title={title} aria-label={label}><Mail size={15} /></a>
  }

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
    await withRowError(order.id, async () => {
      await deleteSupplierOrder(supabase, order.id)
      await load()
      pushUndo({
        message: 'Ordine eliminato.',
        undo: async () => {
          await restoreSupplierOrder(supabase, order)
          await load()
        },
      })
    })
  }

  async function changeProgress(order: SupplierOrder, progress: SupplierOrderProgress) {
    await withRowError(order.id, async () => {
      await setSupplierOrderProgress(supabase, order.id, progress)
      await load()
      pushUndo({
        message: `Ordine segnato come ${SUPPLIER_ORDER_STATUS_LABELS[progress.status].toLowerCase()}.`,
        undo: async () => {
          await setSupplierOrderProgress(supabase, order.id, order)
          await load()
        },
      })
    })
  }

  // Cataloguing and storing need an answer (which item, where), so they
  // open a modal; the first two steps are a plain click.
  function advance(order: SupplierOrder) {
    const next = nextOrderStatus(order.status)
    if (next === 'catalogato') setCatalogOrder(order)
    else if (next === 'immagazzinato') setStoreOrder(order)
    else if (next) void changeProgress(order, { ...order, status: next })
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
          <FullscreenableCard label="Articoli e scorte">
            <div className="dining-grid-toolbar">
              <h2 style={{ margin: 0, fontSize: 15, flex: 1 }}>Articoli e scorte</h2>
              {canManage ? <Button variant="secondary" onClick={() => setItemModal('new')}><Plus size={15} /> Nuovo articolo</Button> : null}
            </div>
            {items.length === 0 ? (
              <p style={{ padding: 20, color: 'var(--muted)', fontSize: 13 }}>Nessun articolo censito.</p>
            ) : (
              <div className="dining-grid-wrap">
                <table className="dining-dense">
                  <thead><tr><th>Articolo</th><th>Categoria</th><th>Scorta</th><th>Dove si trova</th><th>Soglia riordino</th><th>Fornitore preferito</th><th>Stato</th><th></th></tr></thead>
                  <tbody>
                    {items.map((item) => {
                      const low = item.stock_quantity <= item.reorder_threshold
                      const preferred = suppliers.find((s) => s.id === item.preferred_supplier_id)
                      return (
                        <tr key={item.id}>
                          <td>{item.name}</td>
                          <td>{categoryName(item.category_id)}</td>
                          <td>{item.stock_quantity}</td>
                          <td>{itemPosition(item, orders, locations) ?? '—'}</td>
                          <td>{item.reorder_threshold}</td>
                          <td>{item.preferred_supplier_id ? supplierName(item.preferred_supplier_id) : '—'}</td>
                          <td><span className={`hk-pill ${low ? 'priority-urgente' : 'status-cleaned'}`}>{low ? 'Sotto scorta' : 'OK'}</span></td>
                          <td>
                            {canManage ? (
                              <div style={{ display: 'flex', gap: 4, justifyContent: 'flex-end' }}>
                                {low ? <button type="button" className="dining-activity-btn" title="Crea ordine" aria-label={`Crea ordine per ${item.name}`} onClick={() => setOrderModal(item)}><ShoppingCart size={15} /></button> : null}
                                {low ? mailButton(preferred ?? null, item.name, `Scrivi una mail d\u2019ordine per ${item.name}`) : null}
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
          </FullscreenableCard>
        </>
      ) : null}

      {subtab === 'ordini' ? (
        <FullscreenableCard label="Ordini">
          <div className="dining-grid-toolbar">
            <h2 style={{ margin: 0, fontSize: 15, flex: 1 }}>Ordini</h2>
            {canManage ? <Button variant="primary" onClick={() => setOrderModal('new')}><Plus size={15} /> Nuovo ordine</Button> : null}
          </div>
          {orders.length === 0 ? (
            <p style={{ padding: 20, color: 'var(--muted)', fontSize: 13 }}>Nessun ordine registrato.</p>
          ) : (
            <div className="dining-grid-wrap">
              <table className="dining-dense">
                <thead><tr><th>Fornitore</th><th>Articoli</th><th>Stato</th><th>Dove si trova</th><th>Data</th><th>Totale</th><th></th></tr></thead>
                <tbody>
                  {orders.map((order) => {
                    const disabled = savingId === order.id
                    const supplier = supplierOf(order.supplier_id)
                    const next = nextOrderStatus(order.status)
                    const NextIcon = next ? NEXT_STEP_ICONS[next] : null
                    const previous = previousOrderProgress(order)
                    return (
                      <tr key={order.id}>
                        <td>{supplierName(order.supplier_id)}</td>
                        <td>{order.item_description} ×{order.quantity}</td>
                        <td><span className={`hk-pill ${SUPPLIER_ORDER_STATUS_PILL[order.status]}`}>{SUPPLIER_ORDER_STATUS_LABELS[order.status]}</span></td>
                        <td>{positionLabel(order, locations) ?? '—'}</td>
                        <td>{formatDate(order.order_date)}</td>
                        <td>{formatEuro(order.total_amount)}</td>
                        <td>
                          <div style={{ display: 'flex', gap: 4, alignItems: 'center', justifyContent: 'flex-end' }}>
                            {supplier?.phone ? (
                              <a className="dining-activity-btn" href={`tel:${supplier.phone}`} title={`Chiama ${supplier.name}`} aria-label={`Chiama ${supplier.name}`}><Phone size={15} /></a>
                            ) : null}
                            {supplier?.email ? mailButton(supplier, null, `Scrivi a ${supplier.name}`) : null}
                            {canManage ? (
                              <>
                                {previous ? (
                                  <button
                                    type="button"
                                    className="dining-activity-btn"
                                    title={`Annulla, torna a "${SUPPLIER_ORDER_STATUS_LABELS[previous.status]}"`}
                                    aria-label="Annulla stato"
                                    disabled={disabled}
                                    onClick={() => void changeProgress(order, previous)}
                                  ><RotateCcw size={15} /></button>
                                ) : null}
                                {next && NextIcon ? (
                                  <button type="button" className="dining-activity-btn" title={NEXT_STEP_LABELS[next]} aria-label={NEXT_STEP_LABELS[next]} disabled={disabled} onClick={() => advance(order)}><NextIcon size={15} /></button>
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
        </FullscreenableCard>
      ) : null}

      {subtab === 'magazzino' ? (
        <MagazzinoPanel
          propertyId={propertyId}
          canManage={canManage}
          orders={orders}
          items={items}
          locations={locations}
          supplierName={supplierName}
          confirm={confirm}
          onEditOrder={setOrderModal}
          onAdvance={advance}
          reload={load}
        />
      ) : null}

      {subtab === 'anagrafica' ? (
        <FullscreenableCard label="Fornitori">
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
                            {supplier.email ? mailButton(supplier, null, `Scrivi a ${supplier.name}`) : null}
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
        </FullscreenableCard>
      ) : null}

      {subtab === 'categorie' ? (
        <CategoriesPanel propertyId={propertyId} canManage={canManage} categories={categories} confirm={confirm} onChanged={load} />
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
          categories={categories}
          locations={locations}
          fallbackPosition={itemModal === 'new' ? null : lastOrderPosition(itemModal.id, orders, locations)}
          reload={load}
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
          locations={locations}
          reload={load}
          order={orderModal !== 'new' && 'status' in orderModal ? orderModal : null}
          fromItem={orderModal !== 'new' && !('status' in orderModal) ? orderModal : null}
          onClose={() => setOrderModal(null)}
          onSaved={() => { setOrderModal(null); void load() }}
        />
      ) : null}
      {catalogOrder ? (
        <CatalogOrderModal
          propertyId={propertyId}
          order={catalogOrder}
          items={items}
          categories={categories}
          onClose={() => setCatalogOrder(null)}
          reload={load}
        />
      ) : null}
      {storeOrder ? (
        <StoreOrderModal
          propertyId={propertyId}
          order={storeOrder}
          locations={locations}
          onClose={() => setStoreOrder(null)}
          reload={load}
        />
      ) : null}
      {mail && mailbox ? (
        <SupplierMailModal
          from={mailbox.email_address}
          propertyName={propertyName}
          suppliers={reachableSuppliers}
          supplierId={mail.supplierId}
          topic={{ itemName: mail.itemName }}
          onClose={() => setMail(null)}
          onSent={(supplier) => { setMail(null); setSent({ open: true, to: supplier.name }) }}
          onFailed={() => void refreshMailbox()}
        />
      ) : null}
      <Toast open={sent.open}>Mail inviata a {sent.to}.</Toast>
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

function InventoryItemModal({ propertyId, suppliers, categories, locations, fallbackPosition, reload, item, onClose, onSaved }: {
  propertyId: string
  suppliers: Supplier[]
  categories: ItemCategory[]
  locations: StorageLocation[]
  // Where the latest stored order put it, shown when none is set here.
  fallbackPosition: string | null
  reload: () => Promise<void>
  item: InventoryItem | null
  onClose: () => void
  onSaved: () => void
}) {
  const [name, setName] = useState(item?.name ?? '')
  const [categoryId, setCategoryId] = useState(item?.category_id ?? '')
  const [stock, setStock] = useState(String(item?.stock_quantity ?? 0))
  const [threshold, setThreshold] = useState(String(item?.reorder_threshold ?? 0))
  const [supplierId, setSupplierId] = useState(item?.preferred_supplier_id ?? '')
  const [locationId, setLocationId] = useState(item?.storage_location_id ?? '')
  const [newLocationName, setNewLocationName] = useState('')
  const [storageDetail, setStorageDetail] = useState(item?.storage_detail ?? '')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const pushUndo = useUndo()
  const ready = Boolean(name.trim()) && (locationId !== NEW || Boolean(newLocationName.trim()))

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!ready) return
    setSubmitting(true)
    setError(null)
    let createdLocationId: string | null = null
    try {
      if (locationId === NEW) createdLocationId = (await createStorageLocation(supabase, propertyId, newLocationName.trim())).id
      const newLocationId = createdLocationId
      const input = {
        name: name.trim(),
        category_id: categoryId || null,
        stock_quantity: Number(stock) || 0,
        reorder_threshold: Number(threshold) || 0,
        preferred_supplier_id: supplierId || null,
        storage_location_id: newLocationId ?? (locationId || null),
        storage_detail: locationId ? storageDetail.trim() : '',
      }
      if (item) {
        await updateInventoryItem(supabase, item.id, input)
        pushUndo({
          message: 'Articolo modificato.',
          undo: async () => {
            const { name, category_id, stock_quantity, reorder_threshold, preferred_supplier_id, storage_location_id, storage_detail } = item
            await updateInventoryItem(supabase, item.id, { name, category_id, stock_quantity, reorder_threshold, preferred_supplier_id, storage_location_id, storage_detail })
            if (newLocationId) await deleteStorageLocation(supabase, newLocationId)
            await reload()
          },
        })
      } else {
        const created = await createInventoryItem(supabase, propertyId, input)
        pushUndo({
          message: 'Articolo creato.',
          undo: async () => {
            await deleteInventoryItem(supabase, created.id)
            if (newLocationId) await deleteStorageLocation(supabase, newLocationId)
            await reload()
          },
        })
      }
      onSaved()
    } catch (cause) {
      // Don't leave a location behind for the retry to duplicate.
      if (createdLocationId) await deleteStorageLocation(supabase, createdLocationId).catch(() => undefined)
      setError(readableError(cause, 'Impossibile salvare l\u2019articolo.'))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Modal open title={item ? 'Modifica articolo' : 'Nuovo articolo'} onClose={onClose} footer={(
      <>
        <Button variant="secondary" onClick={onClose}>Annulla</Button>
        <Button variant="primary" type="submit" form="hk-item-form" disabled={submitting || !ready}>{item ? 'Salva' : 'Crea articolo'}</Button>
      </>
    )}>
      <form className="modal-form" id="hk-item-form" onSubmit={submit}>
        {error ? <div className="shell-alert error" role="alert">{error}</div> : null}
        <label className="form-field"><span>Nome</span><input required maxLength={160} value={name} onChange={(e) => setName(e.target.value)} /></label>
        <label className="form-field"><span>Categoria</span>
          <Select id="hk-item-category" name="category" value={categoryId} onChange={setCategoryId}>
            <option value="">— Nessuna —</option>
            {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
        </label>
        <div className="dining-field-grid">
          <label className="form-field"><span>Scorta attuale</span><input type="number" min={0} value={stock} onChange={(e) => setStock(e.target.value)} /></label>
          <label className="form-field"><span>Soglia riordino</span><input type="number" min={0} value={threshold} onChange={(e) => setThreshold(e.target.value)} /></label>
        </div>
        <label className="form-field"><span>Dove si trova</span>
          <Select id="hk-item-location" name="location" value={locationId} onChange={setLocationId}>
            <option value="">{fallbackPosition ? `Come l’ultimo ordine (${fallbackPosition})` : '— Non indicato —'}</option>
            <option value={NEW}>Crea nuova posizione</option>
            {locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </Select>
        </label>
        {locationId === NEW ? (
          <label className="form-field"><span>Nome posizione</span><input required maxLength={120} value={newLocationName} onChange={(e) => setNewLocationName(e.target.value)} placeholder="es. Magazzino piano -1" /></label>
        ) : null}
        {locationId ? (
          <label className="form-field"><span>Dettaglio (opzionale)</span><input maxLength={200} value={storageDetail} onChange={(e) => setStorageDetail(e.target.value)} placeholder="es. Scaffale B, ripiano 2" /></label>
        ) : null}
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

function OrderModal({ propertyId, suppliers, items, locations, reload, order, fromItem, onClose, onSaved }: {
  propertyId: string
  suppliers: Supplier[]
  items: InventoryItem[]
  locations: StorageLocation[]
  reload: () => Promise<void>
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
  const [locationId, setLocationId] = useState(order?.storage_location_id ?? '')
  const [storageDetail, setStorageDetail] = useState(order?.storage_detail ?? '')
  const stored = order?.status === 'immagazzinato'
  const catalogued = stored || order?.status === 'catalogato'
  const pushUndo = useUndo()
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
          ...(stored ? { storage_location_id: locationId, storage_detail: storageDetail.trim() } : {}),
        })
        pushUndo({
          message: 'Ordine modificato.',
          undo: async () => {
            const { supplier_id, item_id, item_description, quantity, total_amount, note, storage_location_id, storage_detail } = order
            await updateSupplierOrder(supabase, order.id, {
              supplier_id, item_id, item_description, quantity, total_amount, note,
              ...(stored ? { storage_location_id, storage_detail } : {}),
            })
            await reload()
          },
        })
      } else {
        const created = await createSupplierOrder(supabase, propertyId, {
          supplier_id: supplierId,
          item_id: itemId || null,
          item_description: description.trim(),
          quantity: Number(quantity) || 1,
          order_date: new Date().toISOString().slice(0, 10),
          total_amount: totalAmount ? Number(totalAmount) : null,
          note: note.trim(),
        })
        pushUndo({
          message: 'Ordine creato.',
          undo: async () => {
            await deleteSupplierOrder(supabase, created.id)
            await reload()
          },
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
          <label className="form-field"><span>{catalogued ? 'Articolo censito' : 'Articolo censito (opzionale)'}</span>
            <Select id="hk-order-item" name="item" value={itemId} onChange={pickItem}>
              {catalogued ? null : <option value="">— Nessuno, descrizione libera —</option>}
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
        {stored ? (
          <div className="dining-field-grid">
            <label className="form-field"><span>Dove si trova</span>
              <Select id="hk-order-location" name="location" value={locationId} onChange={setLocationId}>
                {locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
              </Select>
            </label>
            <label className="form-field"><span>Dettaglio (scaffale, armadio…)</span><input maxLength={200} value={storageDetail} onChange={(e) => setStorageDetail(e.target.value)} /></label>
          </div>
        ) : null}
        <label className="form-field"><span>Note</span><textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} rows={2} /></label>
        <AttachmentsSection propertyId={propertyId} entityType="supplier_order" entityId={order?.id ?? null} />
      </form>
    </Modal>
  )
}

function CategoriesPanel({ propertyId, canManage, categories, confirm, onChanged }: {
  propertyId: string
  canManage: boolean
  categories: ItemCategory[]
  confirm: (options: { title: string; description: string; confirmLabel: string }) => Promise<boolean>
  onChanged: () => void
}) {
  const [categoryModal, setCategoryModal] = useState<ItemCategory | 'new' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const sorted = useMemo(() => [...categories].sort((a, b) => a.sort_order - b.sort_order), [categories])

  async function swap(a: ItemCategory, b: ItemCategory) {
    setError(null)
    try {
      await Promise.all([
        updateItemCategory(supabase, a.id, { sort_order: b.sort_order }),
        updateItemCategory(supabase, b.id, { sort_order: a.sort_order }),
      ])
      onChanged()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Impossibile riordinare le categorie.')
    }
  }

  async function onDelete(category: ItemCategory) {
    const confirmed = await confirm({
      title: 'Eliminare la categoria?',
      description: `"${category.name}" verrà rimossa. Gli articoli che la usano restano, senza categoria.`,
      confirmLabel: 'Elimina',
    })
    if (!confirmed) return
    try {
      await deleteItemCategory(supabase, category.id)
      onChanged()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Impossibile eliminare la categoria.')
    }
  }

  return (
    <FullscreenableCard label="Categorie articoli">
      <div className="dining-grid-toolbar">
        <h2 style={{ margin: 0, fontSize: 15, flex: 1 }}>Categorie articoli</h2>
        {canManage ? <Button variant="secondary" onClick={() => setCategoryModal('new')}><Plus size={15} /> Nuova categoria</Button> : null}
      </div>
      {error ? <div className="shell-alert error" role="alert" style={{ margin: '0 20px 14px' }}>{error}</div> : null}
      {sorted.length === 0 ? (
        <p style={{ padding: 20, color: 'var(--muted)', fontSize: 13 }}>Nessuna categoria creata. Gli articoli restano organizzabili senza categoria finché non ne crei una.</p>
      ) : (
        <div className="dining-grid-wrap">
          <table className="dining-dense">
            <thead><tr><th>Nome</th><th></th></tr></thead>
            <tbody>
              {sorted.map((category, index) => (
                <tr key={category.id}>
                  <td>{category.name}</td>
                  <td>
                    {canManage ? (
                      <div style={{ display: 'flex', gap: 4, justifyContent: 'flex-end' }}>
                        <button type="button" className="dining-activity-btn" title="Sposta su" aria-label={`Sposta su ${category.name}`} disabled={index === 0} onClick={() => void swap(category, sorted[index - 1])}><ArrowUp size={15} /></button>
                        <button type="button" className="dining-activity-btn" title="Sposta giù" aria-label={`Sposta giù ${category.name}`} disabled={index === sorted.length - 1} onClick={() => void swap(category, sorted[index + 1])}><ArrowDown size={15} /></button>
                        <button type="button" className="dining-activity-btn" title="Modifica categoria" aria-label={`Modifica ${category.name}`} onClick={() => setCategoryModal(category)}><Pencil size={15} /></button>
                        <button type="button" className="dining-activity-btn" title="Elimina categoria" aria-label={`Elimina ${category.name}`} onClick={() => void onDelete(category)}><Trash2 size={15} /></button>
                      </div>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {categoryModal ? (
        <CategoryModal
          propertyId={propertyId}
          nextSortOrder={categories.length}
          category={categoryModal === 'new' ? null : categoryModal}
          onClose={() => setCategoryModal(null)}
          onSaved={() => { setCategoryModal(null); onChanged() }}
        />
      ) : null}
    </FullscreenableCard>
  )
}

function CategoryModal({ propertyId, nextSortOrder, category, onClose, onSaved }: {
  propertyId: string
  nextSortOrder: number
  category: ItemCategory | null
  onClose: () => void
  onSaved: () => void
}) {
  const [name, setName] = useState(category?.name ?? '')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!name.trim()) return
    setSubmitting(true)
    setError(null)
    try {
      if (category) {
        await updateItemCategory(supabase, category.id, { name: name.trim() })
      } else {
        await createItemCategory(supabase, propertyId, name.trim(), nextSortOrder)
      }
      onSaved()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Impossibile salvare la categoria.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Modal open title={category ? 'Modifica categoria' : 'Nuova categoria'} onClose={onClose} footer={(
      <>
        <Button variant="secondary" onClick={onClose}>Annulla</Button>
        <Button variant="primary" type="submit" form="hk-category-form" disabled={submitting || !name.trim()}>{category ? 'Salva' : 'Crea categoria'}</Button>
      </>
    )}>
      <form className="modal-form" id="hk-category-form" onSubmit={submit}>
        {error ? <div className="shell-alert error" role="alert">{error}</div> : null}
        <label className="form-field"><span>Nome</span><input required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} placeholder="es. Amenities" /></label>
      </form>
    </Modal>
  )
}
