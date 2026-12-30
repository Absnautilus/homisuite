import type { StorageLocation, SupplierOrder, SupplierOrderStatus } from './types'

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

export function orderPosition(order: SupplierOrder, locations: StorageLocation[]): string | null {
  const location = locations.find((l) => l.id === order.storage_location_id)
  if (!location) return null
  return order.storage_detail ? `${location.name} · ${order.storage_detail}` : location.name
}
