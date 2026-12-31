import { lazy, Suspense, useState, useEffect } from 'react'
import { Button } from '@homisuite/ui'
import { supabase } from '../core/client'

const Workspace = lazy(()=>import('./Workspace'))

export default function Gate(){
 const [state,set]=useState('checking')
 const [error,show]=useState(false)
 useEffect(()=>{
   let generation=0
   async function check(active:boolean){
     const n=++generation
     if(!active){set('login');return}
     const result=await supabase.rpc('platform_has_permission',{p_permission_slug:'platform.admins.manage'})
     if(n===generation)set(!result.error&&result.data===true?'allowed':'denied')
   }
   const {data}=supabase.auth.onAuthStateChange((event,session)=>{
     if(event!=='TOKEN_REFRESHED')set('checking')
     setTimeout(()=>void check(!!session),0)
   })
   const refresh=()=>void supabase.auth.getSession().then(r=>check(!!r.data.session))
   window.addEventListener('focus',refresh)
   const timer=setInterval(refresh,60000)
   return ()=>{generation++;clearInterval(timer);window.removeEventListener('focus',refresh);data.subscription.unsubscribe()}
 },[])
 const exit=async()=>{await supabase.auth.signOut({scope:'local'});window.location.reload()}
 if(state==='allowed')return <Suspense fallback={null}><Workspace exit={exit}/></Suspense>
 return <div style={{maxWidth:400,margin:'14vh auto',padding:24}}>
 <h1>homisuite</h1>
 {state==='checking'? 'Verifica accesso…':state==='denied'?<><p>Accesso non autorizzato.</p><Button onClick={exit}>Esci</Button></>:
 <form style={{position:'static',height:'auto',display:'grid',gap:15}} onSubmit={async e=>{
   e.preventDefault()
   const f=new FormData(e.currentTarget)
   const {error}=await supabase.auth.signInWithPassword({email:String(f.get('email')).trim(),password:String(f.get('password'))})
   show(!!error)
 }}>
 <h2>Accesso riservato</h2>
 <input type="email" name="email" autoComplete="username" required aria-label="Email" placeholder="Email"/>
 <input type="password" name="password" autoComplete="current-password" required aria-label="Password" placeholder="Password"/>
 <Button type="submit">Accedi</Button>
 {error&&<p role="alert">Accesso non riuscito.</p>}
 </form>}</div>
}
