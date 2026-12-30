import assert from 'node:assert/strict'
import { URL } from 'node:url'
import test from 'node:test'
import { orderMailto } from './supplierMail.ts'

const supplier = { name: 'Pulitalia', contact_name: null, email: 'ordini@pulitalia.example' }

test('the order email is addressed to the supplier and names the item', () => {
  const url = new URL(orderMailto({ itemName: 'Sapone & gel', supplier, propertyName: 'Hotel Demo' }))
  assert.equal(url.pathname, 'ordini@pulitalia.example')
  assert.equal(url.searchParams.get('subject'), 'Ordine Sapone & gel – Hotel Demo')
  assert.match(url.searchParams.get('body'), /^Buongiorno Pulitalia,\r\n[\s\S]*- Articolo: Sapone & gel\r\n/)
})

test('without a supplier the recipient is left empty', () => {
  const href = orderMailto({ itemName: 'Bicchierini', supplier: null, propertyName: 'Hotel Demo' })
  assert.ok(href.startsWith('mailto:?subject='))
})

test('an address cannot add extra headers', () => {
  const href = orderMailto({ itemName: 'X', supplier: { ...supplier, email: 'a@b.c?bcc=z@z.z' }, propertyName: 'H' })
  assert.equal(new URL(href).searchParams.get('bcc'), null)
})
