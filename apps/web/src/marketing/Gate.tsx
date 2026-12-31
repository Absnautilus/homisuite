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
 return <main className="login-screen"><div className="login-card">
 <div className="login-brand"><img src="/icon-192.png" width={36} height={36} alt=""/>Homisuite</div>
 <div className="login-copy"><h1>Accesso riservato</h1><p>Accedi con il tuo account di amministratore della piattaforma.</p></div>
 {state==='checking'? 'Verifica accesso…':state==='denied'?<><p>Accesso non autorizzato.</p><Button onClick={exit}>Esci</Button></>:
 <form className="login-form" onSubmit={async e=>{
   e.preventDefault()
   const f=new FormData(e.currentTarget)
   const {error}=await supabase.auth.signInWithPassword({email:String(f.get('email')).trim(),password:String(f.get('password'))})
   show(!!error)
 }}>

 <label>Email<input type="email" name="email" autoComplete="username" required aria-label="Email" placeholder="nome@hotel.it"/></label>
 <label>Password<input type="password" name="password" autoComplete="current-password" required aria-label="Password" placeholder="Password"/></label>
 <Button variant="primary" className="login-submit" style={{justifyContent:"center",width:"100%"}} type="submit">Accedi</Button>
 {error&&<p className="login-error" role="alert">Accesso non riuscito.</p>}
 </form>}</div></main>
}
