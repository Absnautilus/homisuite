import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react'
import { Camera } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { getAttachmentUrl, listAttachments, uploadAttachment } from '@/lib/staff-api'
import { useLocale } from '@/lib/i18n/locale-context'
import type { Attachment, AttachmentEntityType } from '@/lib/types'

const ACCEPT = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
const MAX_BYTES = 10 * 1024 * 1024

export function AttachmentsSection({ propertyId, entityType, entityId, title }: { propertyId: string; entityType: AttachmentEntityType; entityId: string; title: string }) {
  const { t } = useLocale()
  const [attachments, setAttachments] = useState<Attachment[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const load = useCallback(async () => {
    try {
      setAttachments(await listAttachments(supabase, propertyId, entityType, entityId))
    } catch {
      // best-effort: an empty list is a safe fallback, the upload button still works
    }
  }, [propertyId, entityType, entityId])

  useEffect(() => {
    void load()
  }, [load])

  async function onFilesSelected(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? [])
    if (fileInputRef.current) fileInputRef.current.value = ''
    if (files.length === 0) return
    setBusy(true)
    setError(null)
    try {
      for (const file of files) {
        if (!ACCEPT.includes(file.type) || file.size > MAX_BYTES) continue
        await uploadAttachment(supabase, propertyId, entityType, entityId, file)
      }
      await load()
    } catch {
      setError(t('room.attachmentsTitle'))
    } finally {
      setBusy(false)
    }
  }

  async function onOpen(attachment: Attachment) {
    try {
      const url = await getAttachmentUrl(supabase, attachment)
      window.open(url, '_blank', 'noopener')
    } catch {
      // nothing to show if this fails — opening is best-effort
    }
  }

  return (
    <div>
      <p className="mb-2 text-xs font-bold uppercase tracking-wide text-muted">{title}</p>
      {error ? <p className="mb-2 text-sm font-semibold text-bad-ink">{error}</p> : null}
      {attachments.length > 0 ? (
        <div className="mb-3 flex flex-wrap gap-2">
          {attachments.map((a) => (
            <button
              key={a.id}
              type="button"
              onClick={() => void onOpen(a)}
              title={a.file_name}
              className="flex h-16 w-16 items-center justify-center overflow-hidden rounded-xl border border-line-strong bg-surface-2 text-xs font-semibold text-muted"
            >
              {a.content_type.startsWith('image/') ? (
                <PhotoThumb attachment={a} />
              ) : (
                <span className="px-1 text-center">PDF</span>
              )}
            </button>
          ))}
        </div>
      ) : null}
      <input ref={fileInputRef} type="file" accept={ACCEPT.join(',')} multiple capture="environment" className="hidden" onChange={(e) => void onFilesSelected(e)} />
      <button
        type="button"
        disabled={busy}
        onClick={() => fileInputRef.current?.click()}
        className="flex h-14 w-full items-center justify-center gap-2 rounded-xl border-2 border-dashed border-line-strong text-sm font-semibold text-muted disabled:opacity-50"
      >
        <Camera size={18} />
        {busy ? t('common.uploading') : t('room.addPhoto')}
      </button>
    </div>
  )
}

function PhotoThumb({ attachment }: { attachment: Attachment }) {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    let active = true
    getAttachmentUrl(supabase, attachment).then((signed) => {
      if (active) setUrl(signed)
    }).catch(() => {})
    return () => {
      active = false
    }
  }, [attachment])
  if (!url) return <span className="text-[10px]">…</span>
  return <img src={url} alt={attachment.file_name} className="h-full w-full object-cover" />
}
