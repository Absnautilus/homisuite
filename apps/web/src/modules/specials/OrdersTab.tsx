import { Fragment, useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { Button, DatePicker, Modal, TimePicker, useRememberedState } from '@homisuite/ui'
import { Check, Plus, Search } from 'lucide-react'
import { FullscreenableCard } from '../../components/FullscreenableCard'
import { Select } from '../../components/Select'
import { supabase } from '../../core/client'
import { claimOrder, createOrder, listOrders, listSpecials, setOrderCompleted, subscribeToOrders, updateOrderPricing, type CreateOrderInput } from './api'
import type { Special, SpecialOrder } from './types'
import { SPECIAL_ORDER_STATUS_LABELS, formatRequestedWhen } from './types'
import { readableSpecialsError } from './readableSpecialsError'
import { OrderDetailSlideOver } from './OrderDetailSlideOver'

function formatEuro(value: number): string {
  return `€ ${value.toLocaleString('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

function orderTotal(order: Pick<SpecialOrder, 'unit_price' | 'discount_amount' | 'surcharge_amount'>): number | null {
  if (order.unit_price == null) return null
  return order.unit_price - order.discount_amount + order.surcharge_amount
}

interface OrdersTabProps {
  hotelId: string
  canManage: boolean
  profileId: string | null
}

export function OrdersTab({ hotelId, canManage, profileId }: OrdersTabProps) {
  const [orders, setOrders] = useState<SpecialOrder[]>([])
  const [specials, setSpecials] = useState<Special[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [rowError, setRowError] = useState<string | null>(null)
  const [createOpen, setCreateOpen] = useRememberedState('specials.createOrderOpen', false)
  const [detailId, setDetailId] = useRememberedState<string | null>('specials.detailOrderId', null)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [claimingId, setClaimingId] = useState<string | null>(null)
  const [completingId, setCompletingId] = useState<string | null>(null)
  const [priceEditorIds, setPriceEditorIds] = useState<Set<string>>(new Set())

  // Honors Home's "apri nel modulo" deep link (?open=<id>) -- a brand new
  // tab/session, so it can't reuse the in-memory remembered-state store a
  // same-tab navigation would. Runs once.
  useEffect(() => {
    const openId = new URLSearchParams(window.location.search).get('open')
    if (openId) setDetailId(openId)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const load = useCallback(async () => {
    try {
      setError(null)
      const [nextOrders, nextSpecials] = await Promise.all([
        listOrders(supabase, hotelId),
        listSpecials(supabase, hotelId),
      ])
      setOrders(nextOrders)
      setSpecials(nextSpecials)
    } catch (cause) {
      setError(readableSpecialsError(cause))
    } finally {
      setLoading(false)
    }
  }, [hotelId])

  useEffect(() => { void load() }, [load])

  useEffect(() => {
    const unsubscribe = subscribeToOrders(supabase, hotelId, () => void load())
    return () => unsubscribe()
  }, [hotelId, load])

  const specialName = (id: string) => specials.find((s) => s.id === id)?.name ?? '—'

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase()
    return orders.filter((o) => {
      if (statusFilter && o.status !== statusFilter) return false
      if (q) {
        const haystack = [o.guest_name, o.room_number ?? '', o.booking_number ?? '', specialName(o.special_id), o.note ?? '', o.staff_notes ?? ''].join(' ').toLowerCase()
        if (!haystack.includes(q)) return false
      }
      return true
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orders, search, statusFilter, specials])

  const selectedOrder = orders.find((o) => o.id === detailId) ?? null

  async function claim(order: SpecialOrder) {
    setClaimingId(order.id)
    setRowError(null)
    try {
      await claimOrder(supabase, order.id, profileId)
      await load()
    } catch (cause) {
      setRowError(readableSpecialsError(cause))
      await load()
    } finally {
      setClaimingId(null)
    }
  }

  async function toggleCompleted(order: SpecialOrder) {
    setCompletingId(order.id)
    setRowError(null)
    try {
      await setOrderCompleted(supabase, order.id, order.status !== 'completed', order.status, order.accepted_by ?? profileId)
      await load()
    } catch (cause) {
      setRowError(readableSpecialsError(cause))
      await load()
    } finally {
      setCompletingId(null)
    }
  }

  function togglePriceEditor(orderId: string) {
    setPriceEditorIds((current) => {
      const next = new Set(current)
      if (next.has(orderId)) next.delete(orderId)
      else next.add(orderId)
      return next
    })
  }

  async function savePricing(order: SpecialOrder, changes: Partial<Pick<SpecialOrder, 'unit_price' | 'discount_amount' | 'surcharge_amount'>>) {
    try {
      await updateOrderPricing(supabase, order.id, changes)
      await load()
    } catch (cause) {
      setRowError(readableSpecialsError(cause))
    }
  }

  return (
    <>
      <FullscreenableCard label="Ordini">
        <div className="section-heading split">
          <div>
            <h2>Ordini</h2>
            <p>Tutti gli ordini per la camera, compresi quelli inseriti telefonicamente o di persona.</p>
          </div>
          {canManage && specials.length > 0 ? <button className="primary-action" type="button" onClick={() => setCreateOpen(true)}><Plus size={17} /> Aggiungi ordine</button> : null}
        </div>
        {error ? <div className="shell-alert error" role="alert">{error}</div> : null}
        {!loading && specials.length === 0 ? (
          <p className="muted dining-empty-hint">Crea prima un prodotto nella scheda "Prodotti".</p>
        ) : (
          <>
          <div className="dining-grid-toolbar">
            <div className="dining-search-box">
              <Search size={15} />
              <input type="search" placeholder="Cerca ospite, camera, prodotto…" value={search} onChange={(event) => setSearch(event.target.value)} />
            </div>
            <Select id="specials-status-filter" name="status-filter" value={statusFilter} onChange={setStatusFilter}>
              <option value="">Tutti gli stati</option>
              {Object.entries(SPECIAL_ORDER_STATUS_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </Select>
          </div>
          {rowError ? <div className="shell-alert error" role="alert" style={{ margin: '0 20px 14px' }}>{rowError}</div> : null}
          <div className="dining-grid-wrap">
            <table className="dining-dense">
              <thead>
                <tr>
                  <th>Creato</th><th>Richiesto per</th><th>Camera</th><th>Prenotazione</th><th>Ospite</th><th>Prodotto</th><th>Quantità</th><th>Stato</th><th>Prezzo</th><th>Pagamento</th><th>Completato</th><th>Note</th><th></th>
                </tr>
              </thead>
              <tbody>
                {visible.map((order) => {
                  const total = orderTotal(order)
                  const priceEditorOpen = priceEditorIds.has(order.id)
                  return (
                  <Fragment key={order.id}>
                  <tr
                    className={order.status === 'cancelled' ? 'dining-row-cancelled' : undefined}
                    onClick={() => setDetailId(order.id)}
                  >
                    <td>{new Date(order.created_at).toLocaleString('it-IT', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}</td>
                    <td>{formatRequestedWhen(order.requested_date, order.requested_time)}</td>
                    <td>{order.room_number ?? '—'}</td>
                    <td>{order.booking_number ?? '—'}</td>
                    <td>{order.guest_name}</td>
                    <td>{specialName(order.special_id)}</td>
                    <td>{order.quantity ?? '—'}</td>
                    <td><span className={`dining-pill status-${order.status}`}>{SPECIAL_ORDER_STATUS_LABELS[order.status]}</span></td>
                    <td onClick={(event) => event.stopPropagation()}>
                      {canManage ? (
                        <button type="button" className={`price-pill${total != null ? ' is-set' : ''}`} onClick={() => togglePriceEditor(order.id)}>
                          {total != null ? formatEuro(total) : '€ Aggiungi prezzo'}
                        </button>
                      ) : total != null ? formatEuro(total) : '—'}
                    </td>
                    <td>
                      {total == null ? '—' : (
                        <span className={`dining-pill status-${order.payment_status}`}>
                          {order.payment_status === 'paid' ? 'Pagato' : 'Da pagare'}
                        </span>
                      )}
                    </td>
                    <td onClick={(event) => event.stopPropagation()}>
                      <button
                        type="button"
                        className={`flag-checkbox${order.status === 'completed' ? ' is-checked' : ''}`}
                        aria-pressed={order.status === 'completed'}
                        aria-label={order.status === 'completed' ? 'Segnato come completato' : 'Segna come completato'}
                        disabled={!canManage || order.status === 'cancelled' || completingId === order.id}
                        onClick={() => void toggleCompleted(order)}
                      >
                        {order.status === 'completed' ? <Check size={13} /> : null}
                      </button>
                    </td>
                    <td>{order.note ?? '—'}</td>
                    <td onClick={(event) => event.stopPropagation()}>
                      {canManage && order.status === 'requested' ? (
                        <Button variant="primary" size="sm" disabled={claimingId === order.id} onClick={() => void claim(order)}>
                          {claimingId === order.id ? 'Attendi…' : 'Prendi in carico'}
                        </Button>
                      ) : null}
                    </td>
                  </tr>
                  {priceEditorOpen ? (
                    <PriceEditorRow
                      colSpan={13}
                      unitPrice={order.unit_price}
                      discount={order.discount_amount}
                      surcharge={order.surcharge_amount}
                      onSave={(changes) => savePricing(order, changes)}
                    />
                  ) : null}
                  </Fragment>
                  )
                })}
              </tbody>
            </table>
            {visible.length === 0 ? <p className="muted" style={{ padding: 24, textAlign: 'center' }}>Nessun ordine trovato.</p> : null}
          </div>
          </>
        )}
      </FullscreenableCard>
      <CreateOrderModal
        open={createOpen}
        specials={specials}
        hotelId={hotelId}
        onClose={() => setCreateOpen(false)}
        onSaved={async () => { setCreateOpen(false); await load() }}
      />
      <OrderDetailSlideOver
        order={selectedOrder}
        specials={specials}
        canManage={canManage}
        profileId={profileId}
        onClose={() => setDetailId(null)}
        onChanged={load}
      />
    </>
  )
}

function CreateOrderModal({ open, specials, hotelId, onClose, onSaved }: {
  open: boolean
  specials: Special[]
  hotelId: string
  onClose: () => void
  onSaved: () => Promise<void>
}) {
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [specialId, setSpecialId] = useState('')
  const [requestedDate, setRequestedDate] = useState('')
  const [requestedTime, setRequestedTime] = useState('')

  useEffect(() => {
    if (open) {
      setSaving(false)
      setError(null)
      setSpecialId(specials[0]?.id ?? '')
      setRequestedDate('')
      setRequestedTime('')
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  const selectedSpecial = specials.find((s) => s.id === specialId) ?? null

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!specialId) {
      setError('Indica il prodotto.')
      return
    }
    setSaving(true)
    setError(null)
    try {
      const form = new FormData(event.currentTarget)
      const quantityRaw = String(form.get('quantity') || '')
      const input: CreateOrderInput = {
        special_id: specialId,
        room_number: String(form.get('room_number') || '') || null,
        booking_number: String(form.get('booking_number') || '') || null,
        guest_name: String(form.get('guest_name')),
        quantity: selectedSpecial?.allows_quantity && quantityRaw ? Number(quantityRaw) : null,
        note: String(form.get('note') || '') || null,
        requested_date: requestedDate || null,
        requested_time: requestedTime || null,
      }
      await createOrder(supabase, hotelId, input)
      await onSaved()
    } catch (cause) {
      setError(readableSpecialsError(cause))
      setSaving(false)
    }
  }

  return (
    <Modal
      open={open}
      title="Aggiungi ordine"
      description="Per un ordine preso telefonicamente o di persona."
      onClose={onClose}
      dismissible={false}
      footer={(
        <>
          <Button variant="secondary" onClick={onClose}>Annulla</Button>
          <Button variant="primary" type="submit" form="special-order-form" disabled={saving}>{saving ? 'Salvataggio…' : 'Salva'}</Button>
        </>
      )}
    >
      <form className="modal-form" id="special-order-form" onSubmit={submit}>
        <label className="form-field"><span>Prodotto *</span>
          <Select id="order-special" name="special_id" value={specialId} onChange={setSpecialId}>
            {specials.map((special) => <option key={special.id} value={special.id}>{special.name}</option>)}
          </Select>
        </label>
        <label className="form-field"><span>Nome ospite</span><input name="guest_name" required minLength={1} maxLength={120} /></label>
        <label className="form-field"><span>Camera</span><input name="room_number" maxLength={20} /></label>
        <label className="form-field"><span>Prenotazione</span><input name="booking_number" maxLength={40} /></label>
        {selectedSpecial?.allows_quantity ? (
          <label className="form-field"><span>Quantità</span><input name="quantity" type="number" min={1} max={50} /></label>
        ) : null}
        <label className="form-field"><span>Data richiesta</span><DatePicker id="order-requested-date" value={requestedDate} onChange={setRequestedDate} ariaLabel="Data richiesta" /></label>
        <label className="form-field"><span>Orario richiesto</span><TimePicker id="order-requested-time" value={requestedTime} onChange={setRequestedTime} ariaLabel="Orario richiesto" /></label>
        <label className="form-field span2"><span>Note</span><textarea name="note" rows={2} maxLength={500} spellCheck={false} /></label>
        {error ? <p className="form-error" role="alert">{error}</p> : null}
      </form>
    </Modal>
  )
}

// Inline price editor, shown as its own table row directly under the order
// it belongs to -- not a modal, so it stays in view next to the rest of the
// row's data while editing. Each field saves independently on blur (no
// separate "save" button), matching how the Taxi/Stato Selects elsewhere in
// these tables already commit on change. Local state mirrors the order's
// own values but is edited freely while typing, so the total updates live
// even before a field has actually saved.
function PriceEditorRow({ unitPrice, discount, surcharge, colSpan, onSave }: {
  unitPrice: number | null
  discount: number
  surcharge: number
  colSpan: number
  onSave: (changes: Partial<Pick<SpecialOrder, 'unit_price' | 'discount_amount' | 'surcharge_amount'>>) => Promise<void>
}) {
  const [price, setPrice] = useState(unitPrice != null ? String(unitPrice) : '')
  const [disc, setDisc] = useState(String(discount))
  const [sur, setSur] = useState(String(surcharge))
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    setPrice(unitPrice != null ? String(unitPrice) : '')
    setDisc(String(discount))
    setSur(String(surcharge))
  }, [unitPrice, discount, surcharge])

  const total = price.trim() === '' ? null : Number(price || 0) - Number(disc || 0) + Number(sur || 0)

  async function commit(field: 'unit_price' | 'discount_amount' | 'surcharge_amount', raw: string) {
    if (field === 'unit_price') {
      const num = raw.trim() === '' ? null : Number(raw)
      if (num != null && (Number.isNaN(num) || num < 0)) return
      if (num === unitPrice) return
      setSaving(true)
      try { await onSave({ unit_price: num }) } finally { setSaving(false) }
      return
    }
    const num = Number(raw || 0)
    if (Number.isNaN(num) || num < 0) return
    const current = field === 'discount_amount' ? discount : surcharge
    if (num === current) return
    setSaving(true)
    try { await onSave({ [field]: num }) } finally { setSaving(false) }
  }

  return (
    <tr className="price-editor-row" onClick={(event) => event.stopPropagation()}>
      <td colSpan={colSpan}>
        <div className="price-editor-grid">
          <label className="form-field">
            <span>Prezzo unitario</span>
            <input type="number" min={0} step={0.5} value={price} disabled={saving} onChange={(e) => setPrice(e.target.value)} onBlur={(e) => void commit('unit_price', e.target.value)} />
          </label>
          <label className="form-field">
            <span>Sconto (€)</span>
            <input type="number" min={0} step={0.5} value={disc} disabled={saving} onChange={(e) => setDisc(e.target.value)} onBlur={(e) => void commit('discount_amount', e.target.value)} />
          </label>
          <label className="form-field">
            <span>Maggiorazione (€)</span>
            <input type="number" min={0} step={0.5} value={sur} disabled={saving} onChange={(e) => setSur(e.target.value)} onBlur={(e) => void commit('surcharge_amount', e.target.value)} />
          </label>
          <div className="price-editor-total">
            <span>Totale</span>
            <b>{total != null ? formatEuro(total) : '—'}</b>
          </div>
        </div>
      </td>
    </tr>
  )
}
