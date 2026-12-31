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
  const panel = useRef<HTMLDialogElement>(null)
  const id = useRef('')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  const [error, setError] = useState('')
  const action = {padding:'10px 15px',borderRadius:12,border:'1px solid #cadbd7',background:'white',color:'#164e46',cursor:'pointer',fontSize:14}
  const input = {display:'block',width:'100%',marginTop:6,padding:10,border:'1px solid #b9cac8',background:'white',color:'#152f30',borderRadius:9,fontSize:16,boxSizing:'border-box' as const}
  return <>
    <button type="button" aria-label="Invia segnalazione" title="Invia segnalazione"
      style={{...action,position:'fixed',left:'max(12px, env(safe-area-inset-left))',bottom:'calc(84px + env(safe-area-inset-bottom))',zIndex:40,boxShadow:'0 3px 14px #143f3920'}}
      onClick={()=>{setDone(false);setError('');panel.current?.showModal()}}>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M4 3h16q2 0 2 2v11q0 2-2 2H9l-6 4V5q0-2 1-2Z M12 7v5m0 2v1"/></svg>
    </button>
    <dialog ref={panel} aria-label="Invia segnalazione" onCancel={e=>{if(busy)e.preventDefault()}}
      style={{margin:'auto',width:'min(440px,92vw)',maxHeight:'90dvh',overflow:'auto',border:0,borderRadius:18,padding:23,boxSizing:'border-box',background:'white',color:'#152f30',boxShadow:'0 12px 64px #162c3440'}}>
      {done ? <div role="status"><h2>Segnalazione ricevuta</h2><p>Grazie per averci aiutato a migliorare homisuite.</p><button style={action} onClick={()=>panel.current?.close()}>Chiudi</button></div> :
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
          const ok = await send({p_id:id.current,p_source:source,p_area:area.slice(0,80),p_category:String(data.get('category')),p_message:message,p_reply:data.has('reply'),p_image:image})
          if(!ok)throw Error()
          id.current='';setDone(true)
        } catch {setError('Invio non riuscito. Controlla la connessione e riprova.')}
        finally {setBusy(false)}
      }}>
        <h2 style={{margin:0,fontSize:22}}>Invia segnalazione</h2>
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
        <label><input type="checkbox" name="reply"/> Potete ricontattarmi per chiarimenti</label>
        {error && <span role="alert">{error}</span>}
        <div style={{display:'flex',justifyContent:'space-between'}}>
          <button type="button" style={action} disabled={busy} onClick={()=>panel.current?.close()}>Chiudi</button>
          <button type="submit" disabled={busy} style={{...action,background:'#08695c',color:'white'}}>{busy?'Invio…':'Invia segnalazione'}</button>
        </div>
      </form>}
    </dialog>
  </>
}
