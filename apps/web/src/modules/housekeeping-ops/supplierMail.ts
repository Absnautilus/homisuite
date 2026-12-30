import type { Supplier } from './types'

export type MailSupplier = Pick<Supplier, 'name' | 'contact_name' | 'email'>

export interface MailText {
  subject: string
  body: string
}

// What the email is about: an item to order, or nothing in particular.
export interface MailTopic {
  itemName: string | null
}

const QUANTITY = '- Quantità:'

export function supplierMail({ itemName }: MailTopic, supplier: MailSupplier | null, propertyName: string): MailText {
  const greeting = supplier ? `Buongiorno ${supplier.contact_name?.trim() || supplier.name},` : 'Buongiorno,'
  const content = itemName
    ? ['vorremmo ordinare:', `- Articolo: ${itemName}`, `${QUANTITY} `, '', 'Potete confermarci disponibilità, prezzo e data di consegna?']
    : ['']
  return {
    subject: itemName ? `Ordine ${itemName} – ${propertyName}` : '',
    body: [greeting, '', ...content, '', 'Grazie,', propertyName].join('\n'),
  }
}

// The template leaves the quantity to fill in: an order must not go out
// with that line still empty.
export function isQuantityMissing(body: string): boolean {
  return body.split(/\r?\n/).some((line) => line.trim() === QUANTITY)
}

// Same email, opened in the user's own mail program. The recipient stays
// empty when there is no supplier with an address.
export function supplierMailto(supplier: MailSupplier | null, { subject, body }: MailText): string {
  const to = encodeURIComponent(supplier?.email?.trim() ?? '').replaceAll('%40', '@')
  if (!subject) return `mailto:${to}`
  return `mailto:${to}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body.replaceAll('\n', '\r\n'))}`
}
