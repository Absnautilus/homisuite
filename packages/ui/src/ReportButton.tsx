import { Button } from './button'
import { IconButton } from './icon-button'
import { Checkbox } from './checkbox'
import { Modal } from './modal'
import { MessageSquareWarning } from 'lucide-react'
import { useRef, useState } from 'react'

type Report = {
  p_source: 'app' | 'partner'
  p_category: string
  p_message: string
  p_area: string
  p_reply: boolean
  p_image: string | null
  p_id: string
}

async function screenshot(file: File) {
  if (!['image/png','image/jpeg','image/webp'].includes(file.type) || file.size > 5242880)
    throw Error('image')
  const pic = await createImageBitmap(file)
  const scale = Math.min(1, 1500 / Math.max(pic.width, pic.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(pic.width * scale))
  canvas.height = Math.max(1, Math.round(pic.height * scale))
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = 'white'
  ctx.fillRect(0,0,canvas.width,canvas.height)
  ctx.drawImage(pic,0,0,canvas.width,canvas.height)
  pic.close()
  const image = canvas.toDataURL('image/jpeg', 0.78)
  if (image.length > 900000) throw Error('image')
  return image
}

export function ReportButton({ source, area, send }: {
  source: Report['p_source']
  area: string
  send: (report: Report) => Promise<boolean>
}) {
  const [open,setOpen]=useState(false)
  const [reply,setReply]=useState(false)
  const id = useRef('')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  const [error, setError] = useState('')
  const input = {display:'block',width:'100%',marginTop:6,padding:10,border:'1px solid var(--line-strong)',background:'var(--surface)',color:'var(--ink)',borderRadius:'var(--r-md)',fontSize:16,boxSizing:'border-box' as const}
  return <>
    <IconButton tone="neutral" label="Invia segnalazione" icon={MessageSquareWarning}
      style={{position:'fixed',right:'max(20px, env(safe-area-inset-right))',bottom:'calc(84px + env(safe-area-inset-bottom))',zIndex:40,boxShadow:'var(--shadow-md)',background:'var(--surface)',color:'var(--accent-text)',border:'1px solid var(--line)'}}
      onClick={()=>{setDone(false);setError('');setReply(false);id.current='';setOpen(true)}}/>
    <Modal open={open} title={done?'Segnalazione ricevuta':'Invia segnalazione'} onClose={()=>{if(!busy)setOpen(false)}} dismissible={done}>
      {done ? <div role="status"><p>Grazie per averci aiutato a migliorare homisuite.</p><Button onClick={()=>setOpen(false)}>Chiudi</Button></div> :
      <form style={{display:'grid',gap:15,fontSize:15}} onSubmit={async e=>{
        e.preventDefault()
        if(busy)return
        const data = new FormData(e.currentTarget)
        const message = String(data.get('message')).trim()
        if(!message){setError('Scrivi una descrizione.');return}
        setBusy(true);setError('')
        try {
          const file = data.get('image') as File
          let image = null
          if(file?.size) {
            try { image = await screenshot(file) }
            catch {setError('Immagine non valida o troppo grande. Ritagliala oppure rimuovila.');return}
          }
          id.current ||= crypto.randomUUID()
          const ok = await send({p_id:id.current,p_source:source,p_area:area.slice(0,80),p_category:String(data.get('category')),p_message:message,p_reply:reply,p_image:image})
          if(!ok)throw Error()
          id.current='';setDone(true)
        } catch {setError('Invio non riuscito. Controlla la connessione e riprova.')}
        finally {setBusy(false)}
      }}>
        <label>Di cosa si tratta?
          <select name="category" style={input}>
            <option value="bug">Problema tecnico</option>
            <option value="improvement">Miglioramento</option>
            <option value="feature">Nuova funzionalità</option>
            <option value="feedback">Commento generale</option>
            <option value="partnership">Proposta di collaborazione</option>
          </select>
        </label>
        <label>Descrizione<textarea required name="message" rows={5} maxLength={4000} style={input} placeholder="Cosa stavi facendo? Cosa ti aspettavi o cosa ti sarebbe utile?" /></label>
        <label>Schermata facoltativa · massimo 5 MB<input style={input} type="file" accept="image/jpeg,image/png,image/webp" name="image"/></label>
        <small>Nascondi i dati degli ospiti e le credenziali. Il tuo account, il portale e la sezione saranno associati alla segnalazione.</small>
        <label style={{display:"flex",gap:10,alignItems:"center"}}><Checkbox checked={reply} onCheckedChange={setReply} aria-label="Ricontatto"/> Potete ricontattarmi per chiarimenti</label>
        {error && <span role="alert">{error}</span>}
        <div style={{display:'flex',justifyContent:'space-between'}}>
          <Button type="button" variant="secondary" disabled={busy} onClick={()=>setOpen(false)}>Chiudi</Button>
          <Button variant="primary" type="submit" loading={busy}>{busy?'Invio…':'Invia segnalazione'}</Button>
        </div>
      </form>}
    </Modal>
  </>
}
