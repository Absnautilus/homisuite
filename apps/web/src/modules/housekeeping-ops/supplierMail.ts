// A ready-to-edit order email, opened in the user's own mail program. The
// recipient stays empty when the item has no preferred supplier with an email.
export function orderMailto({ itemName, supplier, propertyName }: {
  itemName: string
  supplier: { name: string; contact_name: string | null; email: string | null } | null
  propertyName: string
}): string {
  const greeting = supplier ? `Buongiorno ${supplier.contact_name?.trim() || supplier.name},` : 'Buongiorno,'
  const body = [
    greeting,
    '',
    'vorremmo ordinare:',
    `- Articolo: ${itemName}`,
    '- Quantità: ',
    '',
    'Potete confermarci disponibilità, prezzo e data di consegna?',
    '',
    'Grazie,',
    propertyName,
  ].join('\r\n')
  const to = encodeURIComponent(supplier?.email?.trim() ?? '').replaceAll('%40', '@')
  return `mailto:${to}?subject=${encodeURIComponent(`Ordine ${itemName} – ${propertyName}`)}&body=${encodeURIComponent(body)}`
}
