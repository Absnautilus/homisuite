import assert from 'node:assert/strict'
import test from 'node:test'
import { itemPosition, nextOrderStatus, positionLabel, previousOrderProgress } from './orderFlow.ts'

const stored = { status: 'immagazzinato', item_id: 'i1', storage_location_id: 'l1', storage_detail: 'Scaffale B' }

test('the flow runs from richiesto to immagazzinato and stops', () => {
  const seen = ['richiesto']
  for (let next = nextOrderStatus('richiesto'); next; next = nextOrderStatus(next)) seen.push(next)
  assert.deepEqual(seen, ['richiesto', 'ordinato', 'consegnato', 'catalogato', 'immagazzinato'])
})

test('stepping back from immagazzinato clears the position and keeps the item', () => {
  assert.deepEqual(previousOrderProgress(stored), { status: 'catalogato', item_id: 'i1', storage_location_id: null, storage_detail: '' })
  assert.equal(previousOrderProgress({ ...stored, status: 'richiesto' }), null)
})

test('the position joins location and detail', () => {
  const locations = [{ id: 'l1', name: 'Magazzino -1' }]
  assert.equal(positionLabel(stored, locations), 'Magazzino -1 · Scaffale B')
  assert.equal(positionLabel({ ...stored, storage_detail: '' }, locations), 'Magazzino -1')
  assert.equal(positionLabel({ ...stored, storage_location_id: null }, locations), null)
})

test('an item shows its own position first, then the latest stored order', () => {
  const locations = [{ id: 'l1', name: 'Magazzino -1' }, { id: 'l2', name: 'Office' }]
  const orders = [{ ...stored, status: 'ordinato', storage_location_id: null }, stored, { ...stored, storage_location_id: 'l2' }]
  const item = { id: 'i1', storage_location_id: null, storage_detail: '' }
  assert.equal(itemPosition(item, orders, locations), 'Magazzino -1 · Scaffale B')
  assert.equal(itemPosition({ ...item, storage_location_id: 'l2' }, orders, locations), 'Office')
  assert.equal(itemPosition({ ...item, id: 'i2' }, orders, locations), null)
})
