import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react'
import { Paperclip, Trash2 } from 'lucide-react'
import { useConfirm } from '../../components/ConfirmDialog'
import { useModuleRuntime } from '../../core/ModuleRuntimeContext'
import { supabase } from '../../core/client'
import { deleteAttachment, getAttachmentUrl, listAttachments, uploadAttachment } from './api'
import type { Attachment, AttachmentEntityType } from './types'

const ATTACHMENT_ACCEPT = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
const ATTACHMENT_MAX_BYTES = 10 * 1024 * 1024

function formatSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

// Shared across Ordini e fornitori (supplier_order), Manutenzione
// (maintenance_ticket) and Pulizia camera (room_task) -- same upload/list/
// delete shape, same RLS shape (housekeeping.manage to write), only
// entity_type/entity_id differ. Rendered inside each entity's edit modal;
// entityId is null while creating a brand-new one (nothing to attach to
// yet -- save first, same as Specials' own photo upload needing a saved
// product id).
interface AttachmentsSectionProps {
  propertyId: string
  entityType: AttachmentEntityType
  entityId: string | null
}

export function AttachmentsSection({ propertyId, entityType, entityId }: AttachmentsSectionProps) {
  const runtime = useModuleRuntime()
  const [attachments, setAttachments] = useState<Attachment[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [confirmDialog, confirm] = useConfirm()

  const load = useCallback(async () => {
    if (!entityId) { setLoading(false); return }
    try {
      setError(null)
      setAttachments(await listAttachments(supabase, propertyId, entityType, [entityId]))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Impossibile caricare gli allegati.')
    } finally {
      setLoading(false)
    }
  }, [propertyId, entityType, entityId])

  useEffect(() => { void load() }, [load])

  async function onFilesSelected(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? [])
    if (fileInputRef.current) fileInputRef.current.value = ''
    if (!entityId || files.length === 0) return
    setBusy(true)
    setError(null)
    try {
      for (const file of files) {
        if (!ATTACHMENT_ACCEPT.includes(file.type)) { setError(`"${file.name}": usa un PDF, JPG, PNG o WEBP.`); continue }
        if (file.size > ATTACHMENT_MAX_BYTES) { setError(`"${file.name}" supera i 10 MB consentiti.`); continue }
        await uploadAttachment(supabase, propertyId, entityType, entityId, file, runtime.session?.user.id ?? null)
      }
      await load()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Impossibile caricare l\u2019allegato.')
    } finally {
      setBusy(false)
    }
  }

  async function onOpen(attachment: Attachment) {
    try {
      const url = await getAttachmentUrl(supabase, attachment)
      window.open(url, '_blank', 'noopener')
    } catch {
      setError('Impossibile aprire l\u2019allegato.')
    }
  }

  async function onDelete(attachment: Attachment) {
    const confirmed = await confirm({
      title: 'Eliminare l\u2019allegato?',
      description: `"${attachment.file_name}" verrà eliminato.`,
      confirmLabel: 'Elimina',
    })
    if (!confirmed) return
    setBusy(true)
    setError(null)
    try {
      await deleteAttachment(supabase, attachment)
      await load()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Impossibile eliminare l\u2019allegato.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="form-field">
      <span>Allegati</span>
      {!entityId ? (
        <p style={{ fontSize: 12, color: 'var(--muted)', margin: 0 }}>Salva prima di aggiungere allegati.</p>
      ) : (
        <>
          {error ? <div className="shell-alert error" role="alert" style={{ fontSize: 12, padding: '6px 10px' }}>{error}</div> : null}
          {!loading && attachments.length === 0 ? (
            <p style={{ fontSize: 12, color: 'var(--muted)', margin: 0 }}>Nessun allegato.</p>
          ) : (
            <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 4 }}>
              {attachments.map((a) => (
                <li key={a.id} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <button
                    type="button"
                    onClick={() => void onOpen(a)}
                    title={a.file_name}
                    style={{ all: 'unset', cursor: 'pointer', flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 12.5, color: 'var(--accent-text)' }}
                  >
                    {a.file_name}
                  </button>
                  <span style={{ fontSize: 11, color: 'var(--muted)', flexShrink: 0 }}>{formatSize(a.size_bytes)}</span>
                  <button type="button" className="dining-activity-btn" title="Elimina allegato" aria-label={`Elimina ${a.file_name}`} disabled={busy} onClick={() => void onDelete(a)}><Trash2 size={13} /></button>
                </li>
              ))}
            </ul>
          )}
          <input ref={fileInputRef} type="file" accept={ATTACHMENT_ACCEPT.join(',')} multiple style={{ display: 'none' }} onChange={(e) => void onFilesSelected(e)} />
          <button type="button" className="dining-activity-btn" title="Aggiungi allegato" aria-label="Aggiungi allegato" disabled={busy} onClick={() => fileInputRef.current?.click()} style={{ alignSelf: 'flex-start', marginTop: 4 }}>
            <Paperclip size={15} />
          </button>
        </>
      )}
      {confirmDialog}
    </div>
  )
}
