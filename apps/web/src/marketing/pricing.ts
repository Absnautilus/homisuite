export type Tier = {from:string; to:string; monthly:string; annual:string; clients:string; prepaid:string}
export type Plan = {id?:string;n?:string;f?:string;rates?:string;included?:string;p?:string|number}
export const emptyTier=(from='1'):Tier=>({from,to:'',monthly:'',annual:'',clients:'',prepaid:''})
export function rates(plan:Plan):Tier[]{
  if(plan.rates)return JSON.parse(plan.rates)
  return [{...emptyTier(),monthly:String(plan.p??'')}]
}
export const ids=(p:Plan)=>p.included?.split(',').filter(Boolean)??[]
export const range=(r:Tier)=>r.to?r.from+'–'+r.to:r.from+'+'
export const cents=(price:string)=>Math.round(Number(price)*100)
export const money=(value:number)=>new Intl.NumberFormat('it-IT',{style:'currency',currency:'EUR'}).format(value/100)
export function totals(rows:Tier[]){
  const hotels=rows.reduce((n,r)=>n+Number(r.clients)+Number(r.prepaid),0)
  const monthly=rows.reduce((n,r)=>n+cents(r.monthly)*Number(r.clients),0)
  const annual=rows.reduce((n,r)=>n+cents(r.annual)*Number(r.prepaid),0)
  return {hotels,year:monthly*12+annual,month:(monthly*12+annual)/12,first:monthly+annual}
}
export function validation(rows:Tier[]){
 for(const [i,r] of rows.entries()){
   if(!r.from||+r.from<1||!Number.isInteger(+r.from)||(r.to&&(!Number.isInteger(+r.to)||+r.to<+r.from)))return 'Controlla i limiti di camere della fascia '+(i+1)+'.'
   if(rows.slice(0,i).some(other=>+r.from<=Number(other.to||Infinity)&&+other.from<=Number(r.to||Infinity)))return 'Le fasce di camere non possono sovrapporsi.'
   if([r.monthly,r.annual].some(v=>v!==''&&(!Number.isFinite(+v)||+v<0||Math.abs(cents(v)-Number(v)*100)>0.00001)))return 'Usa importi positivi o zero con al massimo due decimali.'
   if([r.clients,r.prepaid].some(v=>!Number.isInteger(+v)||+v<0))return 'Inserisci un numero intero di hotel.'
   if((+r.clients&&!r.monthly)||(+r.prepaid&&!r.annual))return 'Indica il prezzo per ogni periodicità con hotel in proiezione.'
 }
 return ''
}
