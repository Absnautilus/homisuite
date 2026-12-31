import { Select } from '../components/Select'
import {useState} from 'react'
import {Button,Checkbox,IconButton} from '@homisuite/ui'
import {Puzzle,Plus,Trash2,Pencil} from 'lucide-react'
import {MODULE_CATALOG} from '../pages/ModulesPage'
import {money,cents,range,totals,validation,emptyTier,rates,ids,type Plan,type Tier} from './pricing'

export type Product={id:string;slug:string;display_name:string;status:string;guest_facing:boolean}
const statuses:Record<string,string>={active:'Disponibile',testing:'In collaudo',beta:'Beta',in_development:'In sviluppo',deprecated:'Deprecato'}
export const title=(m:Product)=>MODULE_CATALOG[m.slug]?.title||m.display_name
const status=(m:Product)=>statuses[m.status]||m.status
function Badge({item}:{item:Product}){
 return <span className={'badge '+(item.status==='active'?'green':item.status==='deprecated'?'red':'amber')}>{status(item)}</span>
}
const suggested:Record<string,string[]>={m0:['dining','experiences','specials','transfers','shifts'],m1:['housekeeping','guest_requests','shifts'],m2:[],m3:[],m5:['reception','shifts']}
export function prepare<T extends Plan>(plan:T,catalog:Product[]){
 const slugs=suggested[plan.id||'']||[]
 return {...plan,included:plan.included??catalog.filter(m=>plan.id==='m4'?m.status!=='deprecated':slugs.includes(m.slug)).map(m=>m.id).join(',')}
}
function Summary({rows}:{rows:Tier[]}){
 const t=totals(rows)
 return <div className="price-summary">{[['Hotel simulati',t.hotels],['Ricavo mensile equivalente',money(t.month)],['Ricavo su 12 mesi',money(t.year)],['Incasso al primo mese',money(t.first)]].map(([label,v])=><div key={label}><small>{label}</small><strong>{v}</strong></div>)}</div>
}
function Saving({row:r}:{row:Tier}){
 if(!r.annual)return <>—</>
 const diff=12*cents(r.monthly)-cents(r.annual)
 return <>{money(cents(r.annual)/12)} al mese{r.monthly&&diff!==0&&<small>{money(Math.abs(diff))} {diff>0?'in meno':'in più'} su 12 mesi</small>}</>
}
export function Builder({plan,catalog,change}:{plan:Plan;catalog:Product[];change:(patch:Partial<Plan>)=>void}){
 const rows=rates(plan),selected=ids(prepare(plan,catalog)),error=validation(rows)
 const update=(next:Tier[])=>change({rates:JSON.stringify(next),p:undefined})
 const missing=selected.filter(id=>!catalog.some(m=>m.id===id))
 return <>
 <strong>Moduli inclusi · {selected.length}</strong>
 {plan.included===undefined&&<small>Selezione suggerita da confermare al salvataggio.</small>}
 <small>Puoi simulare anche moduli in collaudo. La selezione non modifica gli accessi degli hotel.</small>
 <div>{catalog.map(m=><label key={m.id} className="price-option">
 <Checkbox aria-label={title(m)} checked={selected.includes(m.id)} onCheckedChange={on=>change({included:(on?[...selected,m.id]:selected.filter(id=>id!==m.id)).join(',')})}/>
 {title(m)}<Badge item={m}/></label>)}</div>
 {missing.length>0&&<Button onClick={()=>change({included:selected.filter(id=>!missing.includes(id)).join(',')})}>Rimuovi {missing.length} moduli fuori catalogo</Button>}
 <strong>Tariffe per hotel</strong><small>Estremi inclusi. Lascia vuoto il massimo per una fascia senza limite. Un prezzo vuoto esclude quella periodicità, zero indica una tariffa gratuita.</small>
 {rows.map((r,i)=>{
 function field(key:keyof Tier,label:string,price=false){
 return <label className="mk-field">{label}<input type="number" step={price?'0.01':1} min={key==='from'||key==='to'?1:0} required={key==='from'} value={r[key]} placeholder={key==='to'?'Senza limite':price?'Da definire':'0'} onChange={e=>update(rows.map((other,j)=>i===j?{...r,[key]:e.target.value}:other))}/></label>
 }
 return <div key={i} className="price-tier">
 <div className="price-line"><strong>Fascia {i+1}</strong>{rows.length>1&&<IconButton label="Rimuovi fascia" tone="danger" icon={Trash2} onClick={()=>update(rows.filter((_,j)=>i!==j))}/>}</div>
 <div className="price-pair">{field('from','Da camere')}{field('to','A camere')}{field('monthly','Mensile (€)',true)}{field('annual','Annuale totale (€)',true)}</div>
 {r.annual&&<small>Con pagamento annuale · <Saving row={r}/></small>}
 {r.monthly&&<div className="price-line"><Button size="sm" onClick={()=>update(rows.map((other,j)=>i===j?{...r,annual:(cents(r.monthly)*12/100).toFixed(2)}:other))}>12 mensilità</Button><Button size="sm" onClick={()=>update(rows.map((other,j)=>i===j?{...r,annual:(cents(r.monthly)*10/100).toFixed(2)}:other))}>2 mesi gratis</Button></div>}
 <strong>Proiezione · numero di hotel</strong>
 <div className="price-pair">{field('clients','Piano mensile')}{field('prepaid','Piano annuale')}</div>
 </div>})}
 <Button onClick={()=>{const last=rows[rows.length-1];update([...rows.map((r,j)=>j===rows.length-1&&!r.to?{...r,to:r.from}:r),emptyTier(String(Number(last.to||last.from)+1))])}}><Plus size={16}/>Aggiungi fascia</Button>
 {error?<p role="alert" className="login-error">{error}</p>:<Summary rows={rows}/>}
 </>
}
export function Offer<T extends Plan>({page,plans,catalog,edit,go}:{page:number;plans:T[];catalog:Product[];edit:(plan:T)=>void;go:(page:number)=>void}){
 const [query,Q]=useState(''),[filter,F]=useState(''),[rooms,R]=useState(''),[cycle,C]=useState('')
 const match=(s:string)=>s.toLowerCase().includes(query.trim().toLowerCase())
 if(page===12)return <>
 <div className="mk-tools"><input type="search" placeholder="Cerca modulo" value={query} onChange={e=>Q(e.target.value)}/><Select name="filtro-offerta" ariaLabel="Stato" value={filter} onChange={F}><option value="">Tutti gli stati</option>{Object.entries(statuses).map(([id,label])=><option key={id} value={id}>{label}</option>)}</Select></div>
 <section><h2>Catalogo di piattaforma · {catalog.length}</h2><p className="price-note">Stati impostati in app.homisuite. Le abilitazioni dei singoli hotel possono variare.</p>
 {catalog.filter(m=>(!filter||m.status===filter)&&match(title(m)+' '+m.display_name)).map(m=>{
 const Icon=MODULE_CATALOG[m.slug]?.icon||Puzzle
 return <div className="mk-row" key={m.id}><i><Icon size={18}/></i><div className="mk-grow"><strong>{title(m)}</strong>
 <small>{m.slug==='dining'?'Ristoranti esterni all’hotel':m.slug==='reception'?'Desktop-first · banco del ricevimento':MODULE_CATALOG[m.slug]?.description||m.display_name}</small>
 <small>{plans.filter(p=>ids(p).includes(m.id)).map(p=>p.n).join(' · ')||'Nessun piano configurato'}</small></div><Badge item={m}/></div>})}</section></>
 const projection=page===13
 const visible=plans.filter(p=>match(p.n||'')&&(!filter||ids(prepare(p,catalog)).includes(filter))).flatMap(p=>rates(p).filter(r=>(!rooms||(+rooms>=+r.from&&+rooms<=Number(r.to||Infinity)))&&(!cycle||(cycle==='month'?r.monthly:r.annual))).map(r=>({p,r})))
 const all=visible.map(({r})=>({...r,clients:cycle==='year'?'':r.clients,prepaid:cycle==='month'?'':r.prepaid}))
 return <>
 <div className="mk-tools"><input type="search" placeholder="Cerca piano" value={query} onChange={e=>Q(e.target.value)}/>
 <Select name="filtro-offerta" ariaLabel="Modulo incluso" value={filter} onChange={F}><option value="">Tutti i moduli</option>{catalog.map(m=><option key={m.id} value={m.id}>{title(m)}</option>)}</Select>
 <input aria-label="Camere hotel" className="price-rooms" type="number" min="1" placeholder="N. camere" value={rooms} onChange={e=>R(e.target.value)}/>
 <Select name="filtro-offerta" ariaLabel="Periodicità" value={cycle} onChange={C}><option value="">Tutte le tariffe</option><option value="month">Mensile</option><option value="year">Annuale</option></Select>
 <Button variant="ghost" onClick={()=>{Q('');F('');R('');C('')}}>Azzera filtri</Button></div>
 {projection&&<><Summary rows={all}/><p className="price-note">Scenario delle fasce visibili, inclusi i piani in prova. Ogni hotel resta 12 mesi. Gli annuali pagano al primo mese. Importi lordi prima di imposte e costi. Modifica un piano per impostare quanti hotel prevedi per fascia.</p></>}
 <section><h2>{projection?'Ricavi per fascia':'Confronto tra piani'}<Button size="sm" onClick={()=>go(projection?1:13)}>{projection?'Piani':'Proiezioni'}</Button></h2>
 {!projection&&<p className="price-note">Prezzi per singolo hotel. Seleziona un piano per configurare moduli, fasce e proiezioni.</p>}
 <div style={{overflowX:'auto'}}><table className="price-table"><thead><tr><th>Piano</th><th>Camere</th>{projection?<><th>Hotel mensili</th><th>Hotel annuali</th><th>Ricavo mensile</th><th>Ricavo annuo</th></>:<><th>Moduli</th><th>Mensile</th><th>Annuale</th><th>Equivalente annuo al mese</th></>}</tr></thead>
 <tbody>{visible.map(({p,r},i)=>{
 const t=totals([all[i]]),selected=ids(prepare(p,catalog))
 return <tr key={p.id+':'+i} onClick={()=>edit(p)}><td><button><Pencil size={15}/>{p.n}</button>{!selected.length&&<small>Da configurare</small>}</td><td>{p.rates?range(r):'Da definire'}</td>
 {projection?<><td>{Number(all[i].clients)}</td><td>{Number(all[i].prepaid)}</td><td>{money(t.month)}</td><td>{money(t.year)}</td></>:<><td>{p.included===undefined&&selected.length>0&&<span className="badge amber">Proposta</span>}{selected.map(id=>{const m=catalog.find(x=>x.id===id);return <small key={id}>{m?title(m)+' · '+status(m):'Fuori catalogo'}</small>})}</td><td>{r.monthly?money(cents(r.monthly)):'—'}</td><td>{r.annual?money(cents(r.annual)):'—'}</td><td><Saving row={r}/></td></>}
 </tr>})}</tbody></table></div>{!visible.length&&<p className="price-note">Nessuna fascia corrisponde ai filtri.</p>}</section></>
}
