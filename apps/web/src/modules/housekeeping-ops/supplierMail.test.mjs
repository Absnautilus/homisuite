import assert from 'node:assert/strict'
import { URL } from 'node:url'
import test from 'node:test'
import { isQuantityMissing, supplierMail, supplierMailto } from './supplierMail.ts'

const supplier = { name: 'Pulitalia', contact_name: null, email: 'ordini@pulitalia.example' }
const order = (itemName, to) => supplierMailto(to, supplierMail({ itemName }, to, 'Hotel Demo'))

test('the order email is addressed to the supplier and names the item', () => {
  const url = new URL(order('Sapone & gel', supplier))
  assert.equal(url.pathname, 'ordini@pulitalia.example')
  assert.equal(url.searchParams.get('subject'), 'Ordine Sapone & gel – Hotel Demo')
  assert.match(url.searchParams.get('body'), /^Buongiorno Pulitalia,\r\n[\s\S]*- Articolo: Sapone & gel\r\n/)
})

test('without a supplier the recipient is left empty', () => {
  assert.ok(order('Bicchierini', null).startsWith('mailto:?subject='))
})

test('an address cannot add extra headers', () => {
  assert.equal(new URL(order('X', { ...supplier, email: 'a@b.c?bcc=z@z.z' })).searchParams.get('bcc'), null)
})

test('an email that is not about an item opens blank in the mail program', () => {
  assert.equal(order(null, supplier), 'mailto:ordini@pulitalia.example')
})

test('the order cannot leave with the quantity still empty', () => {
  const { body } = supplierMail({ itemName: 'Bicchierini' }, supplier, 'Hotel Demo')
  assert.equal(isQuantityMissing(body), true)
  assert.equal(isQuantityMissing(body.replace('Quantità: ', 'Quantità: 200')), false)
  assert.equal(isQuantityMissing(supplierMail({ itemName: null }, supplier, 'Hotel Demo').body), false)
})
