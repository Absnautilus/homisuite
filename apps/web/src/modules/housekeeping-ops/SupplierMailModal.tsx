import { useState, type FormEvent } from 'react'
import { Button, Modal } from '@homisuite/ui'
import { Select } from '../../components/Select'
import { supabase } from '../../core/client'
import { sendSupplierEmail, SmartInboxActionError } from '../smart-inbox/api'
import { actionErrorLabel } from '../smart-inbox/labels'
import { isQuantityMissing, supplierMail, type MailTopic } from './supplierMail'
import type { Supplier } from './types'

// Writes to a supplier from the mailbox connected in Smart Inbox. Only
// suppliers with a saved address can be picked: the server sends to that
// address and nowhere else.
export function SupplierMailModal({ from, propertyName, suppliers, supplierId: initialSupplierId, topic, onClose, onSent, onFailed }: {
  from: string
  propertyName: string
  suppliers: Supplier[]
  supplierId: string | null
  topic: MailTopic
  onClose: () => void
  onSent: (supplier: Supplier) => void
  onFailed: () => void
}) {
  const [supplierId, setSupplierId] = useState(initialSupplierId ?? '')
  const supplier = suppliers.find((s) => s.id === supplierId) ?? null
  const template = supplierMail(topic, supplier, propertyName)
  const [subject, setSubject] = useState(template.subject)
  // null until edited, so the greeting follows the chosen supplier.
  const [editedBody, setEditedBody] = useState<string | null>(null)
  const body = editedBody ?? template.body
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!supplier || !subject.trim() || !body.trim()) return
    if (isQuantityMissing(body)) {
      setError('Indica la quantità prima di inviare.')
      return
    }
    setSending(true)
    setError(null)
    try {
      await sendSupplierEmail(supabase, { supplierId: supplier.id, subject: subject.trim(), body })
      onSent(supplier)
    } catch (cause) {
      const code = cause instanceof SmartInboxActionError ? cause.code : null
      // No answer from the server: the email may have left all the same.
      setError(code ? actionErrorLabel(code) : `Non sappiamo se la mail è partita: controlla la posta inviata di ${from} prima di riprovare.`)
      setSending(false)
      onFailed()
    }
  }

  return (
    <Modal open title="Scrivi al fornitore" onClose={sending ? () => {} : onClose} footer={(
      <>
        <Button variant="secondary" onClick={onClose} disabled={sending}>Annulla</Button>
        <Button variant="primary" type="submit" form="hk-supplier-mail-form" disabled={sending || !supplier || !subject.trim() || !body.trim()}>{sending ? 'Invio…' : 'Invia'}</Button>
      </>
    )}>
      <form className="modal-form" id="hk-supplier-mail-form" onSubmit={submit}>
        {error ? <div className="shell-alert error" role="alert">{error}</div> : null}
        <p style={{ margin: 0, color: 'var(--muted)', fontSize: 13 }}>Parte da {from}{supplier ? ` e arriva a ${supplier.email}` : ''}.</p>
        <label className="form-field"><span>Fornitore</span>
          <Select id="hk-supplier-mail-to" name="supplier" value={supplierId} onChange={setSupplierId}>
            <option value="">— Seleziona —</option>
            {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </Select>
        </label>
        <label className="form-field"><span>Oggetto</span><input required maxLength={250} value={subject} onChange={(e) => setSubject(e.target.value)} /></label>
        <label className="form-field"><span>Messaggio</span><textarea required maxLength={20000} rows={12} value={body} onChange={(e) => setEditedBody(e.target.value)} /></label>
      </form>
    </Modal>
  )
}
