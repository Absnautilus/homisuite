// Run from the repository root, against a fresh local Supabase CLI stack only.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync, realpathSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { createClient } from '@supabase/supabase-js'

const destination = resolve(process.argv[2] || '../partner-demo.json')
assert(!realpathSync(dirname(destination)).startsWith(realpathSync('.')), 'Choose a private location outside the repository')
const { API_URL, SERVICE_ROLE_KEY, ANON_KEY } = JSON.parse(execFileSync('supabase', ['status','-o','json']))
assert.equal(API_URL, 'http://127.0.0.1:54321')
const client = key => createClient(API_URL, key, {auth:{persistSession:false, autoRefreshToken:false}})
const admin = client(SERVICE_ROLE_KEY).auth.admin
function sql(input, args = []) {
  return execFileSync('docker', ['exec','-i','supabase_db_hotsflow-core','psql','-XAtq','-U','postgres','-v','ON_ERROR_STOP=1',...args], {input,encoding:'utf8'}).trim()
}
const modules = ['dining','experiences','specials']
async function provision() {
  assert.equal(sql('select exists(select from hotels) or exists(select from auth.users) or exists(select from service_partners);'), 'f')
  const accounts = modules.map(module => ({
    module, email: module+'@partner.example.test', password:randomBytes(24).toString('base64url')
  }))
  writeFileSync(destination, JSON.stringify(accounts,null,2), {mode:0o600, flag:'wx'})
  const ids = []
  try {
    for (const {email,password} of accounts) {
      const {data,error} = await admin.createUser({email,password,email_confirm:true})
      if (error) throw error
      ids.push(data.user.id)
    }
    sql(readFileSync('scripts/partner-demo.sql','utf8'),
      ['restaurant','experience','special'].flatMap((kind,i)=>['-v',kind+'_user='+ids[i]]))
  } catch (error) {
    for (const id of ids) await admin.deleteUser(id)
    throw error
  }
  return accounts
}

// After a failed check, rerun against the same three accounts without reseeding.
const accounts = existsSync(destination)
  ? JSON.parse(readFileSync(destination,'utf8'))
  : await provision()
assert.deepEqual(accounts.map(a=>a.module),modules)
for (const test of ['experience-quotes','partner-services']) {
  sql(readFileSync('scripts/check-'+test+'.sql','utf8'))
}
for (const {module,email,password} of accounts) {
  const db = client(ANON_KEY)
  const {error} = await db.auth.signInWithPassword({email,password})
  if (error) throw error
  const {data:catalog} = await db.rpc('partner_catalog').throwOnError()
  assert.deepEqual(catalog.map(c=>[c.module,c.rate]),[[module,12]])
  const {data:requests} = await db.rpc('partner_requests').throwOnError()
  const {data:dining} = await db.from('restaurant_reservation_requests').select('confirmation_status').throwOnError()
  assert.equal(dining.length,module==='dining'?3:0)
  assert.equal(requests.length,module==='dining'?0:3)
  assert(requests.every(r=>r.module===module))
  const states = [...requests.map(r=>r.status),...dining.map(r=>r.confirmation_status)]
  assert.equal(states.filter(s=>['pending','new','requested'].includes(s)).length,2)
  // A second connection changes all revisions. Only our own may be delivered.
  const {data:own} = await db.from('partner_refresh').select('partner').single().throwOnError()
  const channel = db.channel('demo-'+module)
  const seen = new Set()
  try {
    await new Promise((resolve,reject)=>{
      channel.on('postgres_changes',{event:'UPDATE',schema:'public',table:'partner_refresh'},
        event=>seen.add(event.new.partner)).subscribe(status=>{
          if (status==='SUBSCRIBED') resolve()
          if (['CHANNEL_ERROR','TIMED_OUT'].includes(status)) reject(new Error(status))
        })
    })
    // On a cold start the replication slot may lag behind the subscription.
    for (let n=0;n<10 && !seen.size;n++) {
      sql('update partner_refresh set revision=gen_random_uuid();')
      await new Promise(done=>setTimeout(done,1000))
    }
    await new Promise(done=>setTimeout(done,500))
    assert.deepEqual([...seen],[own.partner])
  } finally {
    await db.removeChannel(channel)
    await db.auth.signOut()
  }
  console.log(module+' OK')
}
