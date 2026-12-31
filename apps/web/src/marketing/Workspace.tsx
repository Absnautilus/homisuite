import { Button, IconButton, PageHeader, Modal, DatePicker } from '@homisuite/ui'
import { readStoredThemePreference, resolveTheme, setThemePreference, subscribeThemeChange } from '../lib/theme'
import { supabase } from '../core/client'
import './workspace.css'
import {useEffect,useState} from 'react'
import {LayoutDashboard,Layers,Target,Users,MessagesSquare,Lightbulb,FlaskConical,CalendarCheck,History,Presentation,Plus,Menu,Sun,Moon,RefreshCw,LogOut,Copy,Trash2,BellRing,Sparkles,Utensils,Flower2,Monitor,Boxes,PanelTop,MessageSquareText,CalendarDays} from 'lucide-react'
const nav=['Panoramica','Moduli e piani','Segmenti','Contatti','Conversazioni','Ipotesi','Test commerciali','Follow-up','Evidenze','Demo e messaggi','Piattaforma','Segnalazioni']
const icons=[LayoutDashboard,Layers,Target,Users,MessagesSquare,Lightbulb,FlaskConical,CalendarCheck,History,Presentation,PanelTop,MessageSquareText]
const modules=['Concierge','Housekeeping','Food & Beverage','Spa','Full Team','Reception','Piattaforma']
const mi=[BellRing,Sparkles,Utensils,Flower2,Boxes,Monitor,PanelTop]
const desc=['Ristoranti esterni all’hotel, esperienze, servizi speciali e transfer','Richieste in camera, assegnazioni e stato delle pulizie','Bar, colazione e ristorante interno','Trattamenti, disponibilità e prenotazioni · in sviluppo','Tutti i moduli operativi in un unico piano','Postazione desktop-first, consegne e attività del ricevimento','Turni, chat interna e app ospiti inclusi in tutti i piani. Integrazioni PMS da verificare per gestionale, dati e direzione di sincronizzazione.']
const states=['Confermata','Da verificare','Da scartare']
const labels:Record<string,string>={n:'Titolo',m:'Modulo',s:'Segmento',c:'Contatto',h:'Ipotesi',d:'Data',b:'Note',p:'Prezzo mensile (€)',a:'Stato',r:'Ruolo e recapiti',o:'Hotel o organizzazione',k:'Tipo',t:'Test commerciale',f:'Funzionalità',g:'Criterio di successo',u:'Tema ricorrente',v:'Esito',l:'Conversazione',z:'Segnalazione',y:'Priorità'}
const fields=['','nfspb','nb','nkorsmb','ndcmshb','namsgb','namshdg vb','ndacmtlb','nkudclmshtzvb','nkmsb','nfb','ndokumaychb'].map(x=>x.replace(' ','').split(''))
const options:Record<number,Record<string,string[]>>={3:{k:['Hotel','Partner'],a:['Da contattare','In dialogo','Demo fissata','Cliente','Chiuso']},5:{a:states},6:{a:['Da avviare','In corso','Concluso']},7:{a:['Da fare','Completato']},8:{k:['Problema','Richiesta','Riscontro'],v:['A favore','Neutro','Contro']},11:{y:['Normale','Alta','Urgente','Bassa'],a:['Nuova','In analisi','Pianificata','Risolta','Archiviata'],o:['app','partner'],k:['Problema tecnico','Miglioramento','Nuova funzionalità','Commento generale','Proposta di collaborazione']},9:{k:['Demo','Messaggio']}}
fields[3].splice(2,0,'a')
const refs:Record<string,number>={m:1,s:2,c:3,h:5,t:6,l:4,z:11}
type R={ [key:string]: string|number|boolean|undefined; j?:number; time?:number; rev?:number; deleted?:boolean } & Partial<Record<'id'|'n'|'d'|'m'|'a'|'b'|'o'|'k'|'h'|'s'|'c'|'report'|'image'|'u'|'y'|'f'|'v',string>>
const seed:R[]=modules.map((n,i)=>({id:'m'+i,j:i===6?10:1,n,f:desc[i]}))
const esc=(x:string)=>x.toLowerCase().trim()
const date=(x?:string)=>x?.split('-').reverse().join('/')
function Original({id}:{id:string}){
 const [report,setReport]=useState<{area:string;source:string;message:string;reply:boolean;author:string;image:string|null}|null>(null)
 useEffect(()=>{let stale=false;void supabase.from('portal_reports').select('*').eq('id',id).single().then(({data}:{data:{area:string;source:string;message:string;reply:boolean;author:string;image:string|null}|null})=>{if(!stale)setReport(data)});return ()=>{stale=true}},[id])
 return report?<details><summary>Originale · {report.source} · {report.area}</summary><p>{report.message}</p><small>Account {report.author} · {report.reply?'Ricontatto consentito':'Ricontatto non richiesto'}</small>{report.image&&<img alt="Schermata allegata" style={{width:'100%'}} src={report.image}/>}</details>:null
}
export default function Workspace({exit}:{exit:()=>void}){
const [data,set]=useState<R[]>(seed),[page,P]=useState(0),[edit,E]=useState<R|null>(null),[menu,M]=useState(false),[add,A]=useState(false),[q,Q]=useState(''),[filters,F]=useState<R>({}),[busy,B]=useState(false),[ready,Y]=useState(false)
async function read(){try{const rows:R[]=[]
for(let start=0;;start+=250){
 const res=await supabase.from('marketing_records').select('body').order('id').range(start,start+249)
 if(res.error)throw res.error
 rows.push(...res.data.map((x:{body:unknown})=>x.body as R).map((body:R)=>body.j===11?{y:'Normale',...body}:body))
 if(res.data.length<250)break
}
set(Array.from(new Map([...seed,...rows].map(x=>[x.id,x])).values()).filter(x=>!x.deleted));Y(true)}catch{Y(false)}}
useEffect(()=>{read()},[])
const list=(j:number)=>data.filter(x=>x.j===j).sort((a,b)=>(j===7?1:-1)*((a.d||'').localeCompare(b.d||'')||(a.time||0)-(b.time||0)))
const name=(id?:string|number|boolean)=>data.find(x=>x.id===id)?.n||''
const match=(x:R)=>Object.keys(filters).every(k=>!filters[k]||x[k]===filters[k])
const rows=(j:number)=>list(j).filter(match)
function go(j:number,f:R={}){P(j);F(f);Q('');M(false);A(false)}
function create(j:number,x:R={}){A(false);E({j,d:fields[j].includes('d')?new Date().toLocaleDateString('sv-SE'):undefined,...Object.fromEntries(Object.entries(options[j]||{}).map(([k,v])=>[k,v[0]])),...(j===5?{a:states[1]}:{}),...Object.fromEntries(Object.entries(filters).filter(([k])=>fields[j].includes(k)&&refs[k])),...Object.fromEntries(Object.entries(x).filter(([k])=>fields[j].includes(k)))})}
async function save(x:R){B(true);try{const body={...x,id:x.id||crypto.randomUUID(),rev:(x.rev||0)+1,time:Date.now()}
const table=supabase.from('marketing_records')
const result=await (x.rev?table.update({body,rev:body.rev}).eq('id',body.id).eq('rev',x.rev):table.insert({id:body.id,body,rev:body.rev})).select('id').single()
if(result.error){await read();throw result.error}
await read();E(null)}catch{alert('Salvataggio non riuscito. Verifica la connessione o riapri la scheda aggiornata.')}finally{B(false)}}
function choices(k:string,j:number){return refs[k]?[...list(refs[k]),...(k==='m'?list(10):[])].map(x=>[x.id||'',x.n||'']):options[j]?.[k]?.map((v:string)=>[v,v])}
function select(k:string,j:number,val:unknown,change:(value:string)=>void,placeholder:string){return <select aria-label={labels[k]} value={String(val||'')} onChange={e=>change(e.target.value)}>{!options[j]?.[k]||placeholder!=='—'?<option value="">{placeholder}</option>:null}{choices(k,j).map(([id,n]:string[])=><option key={id} value={id}>{n}</option>)}</select>}
function badge(x:R){return x.a&&<span className={'badge '+(['green','amber','red'][states.indexOf(x.a)]||'accent')}>{x.a}</span>}
function icon(x:R){const i=modules.indexOf(name(x.m)||x.n||''),I=mi[i]||icons[x.j!];return <i className={'color'+i}><I size={19}/></i>}
function card(x:R){return <button className="mk-row" key={x.id} onClick={()=>E(x)}>{icon(x)}<div className="mk-grow"><strong>{x.n}</strong><small>{[x.d&&fields[x.j!].includes('d')&&date(x.d),name(x.m),name(x.c),x.o,x.y,x.k,x.u,x.j===5&&list(8).filter(y=>y.h===x.id).length+' evidenze',x.j===8&&x.v].filter(Boolean).join(' · ')}</small>{[2,9,10,8,4,6].includes(x.j!)&&<p>{x.f||x.b}</p>}</div>{badge(x)}</button>}
const hyp=rows(5),counts=states.map(a=>hyp.filter(x=>x.a===a).length),total=hyp.length||1,follow=rows(7).filter(x=>x.a==='Da fare')
const visible=rows(page).filter(x=>fields[page].some(k=>esc(String(refs[k]?name(x[k]):x[k]||'')).includes(esc(q))))
const filtersFor=page===0?['m']:fields[page].filter(k=>choices(k,page))
const [theme,setTheme]=useState(()=>resolveTheme(readStoredThemePreference()))
useEffect(()=>subscribeThemeChange(()=>setTheme(resolveTheme(readStoredThemePreference()))),[])
const dark=theme==='dark'
return <div className="platform-shell marketing">
<aside className={'platform-sidebar'+(menu?' is-open':'')}>
<div className="platform-sidebar-brand"><img className="platform-sidebar-mark" src="/icon-192.png" width={24} height={24} alt=""/><span>Homisuite<small>Marketing</small></span></div>
<nav className="platform-sidebar-nav" aria-label="Marketing">
{[0,11,1,10,2,3,4,7,5,8,6,9].map(j=>{const I=icons[j];return <div key={j}>
{[1,3,5,9].includes(j)&&<div className="mk-group">{({1:'Offerta',3:'Relazioni',5:'Validazione',9:'Materiali'} as Record<number,string>)[j]}</div>}
<button className={'platform-nav-item'+(page===j?' active':'')} aria-current={page===j?'page':undefined} onClick={()=>go(j)}><I size={17}/><span>{nav[j]}</span>{j===11&&list(11).some(x=>x.a==='Nuova')&&<span className="badge accent">{list(11).filter(x=>x.a==='Nuova').length}</span>}</button></div>})}</nav>
<button className="platform-sidebar-theme-toggle" onClick={()=>setThemePreference(dark?'light':'dark')}>{dark?<Sun size={16}/>:<Moon size={16}/>}Tema {dark?'chiaro':'scuro'}</button>
<button className="platform-sidebar-logout" onClick={exit}><LogOut size={16}/>Esci</button></aside>
{menu&&<button className="mk-shade" aria-label="Chiudi navigazione" onClick={()=>M(false)}/>}
<main className="platform-content"><article>
<div className="mk-mobile"><IconButton tone="neutral" label="Navigazione" icon={Menu} onClick={()=>M(true)}/>Homisuite</div>
<PageHeader eyebrow="Validazione commerciale" title={nav[page]} actions={<div className="platform-page-head-actions">
{!page&&select('m',0,filters.m,vv,'Tutti i moduli')}
<IconButton tone="neutral" label="Aggiorna" icon={RefreshCw} onClick={()=>void read()}/>
<Button variant="primary" disabled={!ready} onClick={()=>page&&page!==10?create(page):A(true)}><Plus size={18}/>Aggiungi</Button></div>}/>
<Modal open={add} title="Aggiungi scheda" onClose={()=>A(false)}><div className="mk-add">{[3,4,8,5,6,7,9,2,1].map((j,i)=>{const I=icons[j];return <Button variant="secondary" key={j} onClick={()=>create(j)}><I size={17}/>{['Contatto','Conversazione','Evidenza','Ipotesi','Test commerciale','Follow-up','Demo o messaggio','Segmento','Piano'][i]}</Button>})}</div></Modal>
{!ready&&<Button variant="ghost" onClick={read}>Caricamento dati · Riprova</Button>}
{!page?<><div className="mk-metrics">{[3,4,6,7].map((j,i)=>{const I=icons[j];return <button key={j} onClick={()=>go(j,{...filters,...(j===7?{a:'Da fare'}:j===6?{a:'In corso'}:{})})}><i className={'color'+i}><I/></i><div><small>{['Contatti','Conversazioni','Test in corso','Follow-up aperti'][i]}</small><b>{j===7?follow.length:j===6?rows(j).filter(x=>x.a==='In corso').length:rows(j).length}</b></div></button>})}</div>
<div className="mk-grid"><section><h2>Ipotesi commerciali<button onClick={()=>go(5,filters)}>Vedi tutte</button></h2>{hyp.slice(0,6).map(card)}{!hyp.length&&<button onClick={()=>create(5)}>Aggiungi ipotesi</button>}</section>
<div><section><h2>Stato delle ipotesi</h2><div className="mk-ring" style={{background:hyp.length?'conic-gradient(var(--green-ink) '+counts[0]/total*100+'%, var(--amber-ink) 0 '+(counts[0]+counts[1])/total*100+'%, var(--red-ink) 0)':'var(--line)'}}><div><b>{hyp.length}</b>Ipotesi</div></div>{['Confermate','Da verificare','Da scartare'].map((v,i)=><button key={v} className="mk-legend" onClick={()=>go(5,{...filters,a:states[i]})}><em style={{background:['var(--green-ink)','var(--amber-ink)','var(--red-ink)'][i]}}/>{v}<b>{counts[i]}</b></button>)}</section><section><h2>Prossimi follow-up<button onClick={()=>go(7,filters)}>Vedi tutti</button></h2>{follow.length?follow.slice(0,3).map(card):<div className="mk-empty"><CalendarDays/>Nessun follow-up aperto<button onClick={()=>create(7)}>+ Pianifica follow-up</button></div>}</section></div></div>
<section><h2>Cronologia delle evidenze<button onClick={()=>go(8,filters)}>Vedi tutte</button></h2>{rows(8).slice(0,5).map(card)}{!rows(8).length&&<button onClick={()=>create(8)}>+ Registra la prima evidenza</button>}</section></>:<>
<div className="mk-tools"><input type="search" placeholder="Cerca…" value={q} onChange={e=>Q(e.target.value)}/>{filtersFor.map(k=><div key={k}>{select(k,page,filters[k],(v:string)=>F({...filters,[k]:v}),(page===11&&k==='o'?'Portale':labels[k])+' · tutti')}</div>)}<Button variant="ghost" onClick={()=>go(page)}>Azzera filtri</Button></div>
{page===8&&<div className="mk-tools">{[...new Set(visible.map(x=>esc(x.u||'')).filter(Boolean))].map(u=><button key={u} onClick={()=>Q(u)}>{u} · {visible.filter(x=>esc(x.u||'')===u).length}</button>)}</div>}
<section>{page===1?<><h2>Confronto tra piani</h2><div style={{overflow:'auto'}}><table><thead><tr><th>Piano</th><th>Funzionalità</th><th>Segmento</th><th>Prezzo mensile</th></tr></thead><tbody>{visible.map(x=><tr key={x.id} onClick={()=>E(x)}><td><button>{icon(x)}{x.n}</button></td><td>{x.f}</td><td>{name(x.s)||'Da definire'}</td><td>{x.p?x.p+' €':'Da testare'}</td></tr>)}</tbody></table></div><h2>Funzionalità condivise</h2>{list(10).map(card)}</>:visible.map(card)}
{!visible.length&&<div className="mk-empty">Nessuna scheda trovata<button onClick={()=>create(page)}>+ Aggiungi scheda</button></div>}</section></>}
</article></main>
{edit&&<Modal key={edit.id||edit.j} open title={nav[edit.j!]} dismissible={false} onClose={()=>{if(!busy)E(null)}} footer={<Button variant="primary" form="marketing-record" type="submit" loading={busy} disabled={!ready||(fields[edit.j!].includes('d')&&!edit.d)}>Salva scheda</Button>}>
<form id="marketing-record" className="mk-form" onSubmit={e=>{e.preventDefault();if(!busy&&(!fields[edit.j!].includes('d')||edit.d))void save(edit)}}>
{edit.report&&<Original key={edit.report} id={edit.report}/>}{fields[edit.j!].map(k=>{const props={'aria-label':labels[k],value:String(edit[k]||''),required:k==='n'||k==='d',onChange:(e:React.ChangeEvent<HTMLInputElement|HTMLTextAreaElement>)=>E({...edit,[k]:e.target.value})};return <div className="mk-field" key={k}>{k==='o'&&edit.j===11?'Portale':k==='n'&&[1,2,3,10].includes(edit.j!)?'Nome':k==='b'&&edit.j===9?'Testo o scaletta':labels[k]}{k==='d'?<DatePicker ariaLabel="Data" value={String(edit.d||'')} onChange={v=>E({...edit,d:v})}/>:choices(k,edit.j!)?select(k,edit.j!,edit[k],(v:string)=>{const source=data.find(x=>x.id===v);const next:R={...edit,[k]:v};if(source)for(const key of ['m','s','c','h'])if(!next[key]&&source[key])next[key]=source[key];E(next)},'—'):(['b','f','g'].includes(k)||(k==='n'&&[5,8,11].includes(edit.j!)))?<textarea rows={k==='n'?2:k==='b'?5:3} {...props}/>:<input type={k==='p'?'number':'text'} step="any" {...props}/>}</div>})}
<div className="mk-tools">{edit.id&&<><Button size="sm" variant="secondary" type="button" onClick={()=>E({...edit,id:undefined,report:undefined,rev:0,n:edit.n+' (copia)'})}><Copy/>Duplica</Button>{!edit.report&&!seed.some(x=>x.id===edit.id&&[1,10].includes(x.j!))&&<Button size="sm" variant="danger" type="button" disabled={busy} onClick={()=>{if(data.some(y=>Object.keys(refs).some(k=>y[k]===edit.id)))return alert('Prima scollega le schede associate.');if(confirm('Eliminare questa scheda?'))save({...edit,deleted:true})}}><Trash2/>Elimina</Button>}</>}</div>
{edit.id&&<>{Object.entries(refs).filter(([,j])=>j===edit.j!).map(([k])=><div key={k}><h2>Schede collegate</h2><div className="mk-tools">{[4,8,7,6].filter(j=>fields[j].includes(k)).map(j=><Button variant="ghost" size="sm" key={j} type="button" onClick={()=>create(j,{n:edit.report?edit.n:undefined,b:edit.report?edit.b:undefined,[k]:edit.id,m:edit.m,s:edit.s,c:edit.j===3?edit.id:edit.c,h:edit.j===5?edit.id:edit.h})}>+ {nav[j]}</Button>)}</div>{data.filter(y=>y[k]===edit.id).map(y=><Button variant="ghost" size="sm" type="button" key={y.id} onClick={()=>E(y)}>{nav[y.j!]} · {y.n} {date(y.d)}</Button>)}</div>)}</>}</form></Modal>}</div>
function vv(v:string){F({m:v})}
}
