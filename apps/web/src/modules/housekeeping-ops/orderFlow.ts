import type { InventoryItem, StorageLocation, SupplierOrder, SupplierOrderStatus } from './types'

export const SUPPLIER_ORDER_FLOW: SupplierOrderStatus[] = ['richiesto', 'ordinato', 'consegnato', 'catalogato', 'immagazzinato']

export const SUPPLIER_ORDER_STATUS_PILL: Record<SupplierOrderStatus, string> = {
  richiesto: 'priority-media',
  ordinato: 'status-in_progress',
  consegnato: 'status-room-cleaned',
  catalogato: 'status-inspected',
  immagazzinato: 'status-cleaned',
}

export function nextOrderStatus(status: SupplierOrderStatus): SupplierOrderStatus | null {
  return SUPPLIER_ORDER_FLOW[SUPPLIER_ORDER_FLOW.indexOf(status) + 1] ?? null
}

// One step back, to fix a status set by mistake. Only a stored order has a
// position, so stepping back always leaves it empty.
export function previousOrderProgress(order: SupplierOrder): Pick<SupplierOrder, 'status' | 'item_id' | 'storage_location_id' | 'storage_detail'> | null {
  const status = SUPPLIER_ORDER_FLOW[SUPPLIER_ORDER_FLOW.indexOf(order.status) - 1]
  return status ? { status, item_id: order.item_id, storage_location_id: null, storage_detail: '' } : null
}

// Works for orders and items alike: both store a location plus a detail.
export function positionLabel(stored: Pick<SupplierOrder, 'storage_location_id' | 'storage_detail'>, locations: StorageLocation[]): string | null {
  const location = locations.find((l) => l.id === stored.storage_location_id)
  if (!location) return null
  return stored.storage_detail ? `${location.name} · ${stored.storage_detail}` : location.name
}

// Expects orders newest first, as listSupplierOrders returns them.
export function lastOrderPosition(itemId: string, orders: SupplierOrder[], locations: StorageLocation[]): string | null {
  const stored = orders.find((o) => o.item_id === itemId && o.status === 'immagazzinato')
  return stored ? positionLabel(stored, locations) : null
}

// Where an item is kept: what was set on the item, else where its latest
// stored order went.
export function itemPosition(item: Pick<InventoryItem, 'id' | 'storage_location_id' | 'storage_detail'>, orders: SupplierOrder[], locations: StorageLocation[]): string | null {
  return positionLabel(item, locations) ?? lastOrderPosition(item.id, orders, locations)
}
