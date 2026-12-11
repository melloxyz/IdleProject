import { spawn } from 'node:child_process'
import { mkdtemp, mkdir, rm, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createRequire } from 'node:module'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { randomBytes } from 'node:crypto'
const require=createRequire(import.meta.url)
const temp=await mkdtemp(join(tmpdir(),'ip-iso-'))
const profile=join(temp,'profile')
const server=createServer((req,res)=>{res.setHeader('Cache-Control','no-store');if(req.url==='/worker.js'){res.writeHead(200,{'Content-Type':'application/javascript'});res.end('self.addEventListener("install",()=>self.skipWaiting());self.addEventListener("activate",e=>e.waitUntil(self.clients.claim()))');return}res.writeHead(200,{'Content-Type':'text/html'});res.end('<!doctype html><title>Recovery fixture</title>')})
const nonce=randomBytes(16).toString('hex')
async function phase(name,expected){
  await rm(join(profile,'isolation-result.json'),{force:true})
  const env={...process.env,IDLEPROJECT_VERIFY_RESULT:'1',IDLEPROJECT_VERIFY_PROFILE:profile,IDLEPROJECT_PRIVACY_RESTART_NONCE:nonce}
  for(const key of Object.keys(env))if(['electron_run_as_node','portable_executable_dir','idleproject_verify_performance','idleproject_upgrade_nonce','idleproject_catalog_restart_nonce'].includes(key.toLowerCase()))delete env[key]
  const child=spawn(require('electron'),[resolve('.'),'--verify-isolation','--verify-account-privacy-restart-'+name],{env,stdio:['ignore','pipe','pipe'],windowsHide:true})
  let out='',overflow=false,timedOut=false
  for(const stream of [child.stdout,child.stderr])stream.on('data',b=>{if(out.length+b.length>2*1024*1024){overflow=true;child.kill()}else out+=b.toString()})
  const timeout=setTimeout(()=>{timedOut=true;child.kill()},60000)
  try{
    const code=await new Promise((ok,reject)=>{child.once('error',reject);child.once('close',ok)})
    const markers=[nonce,...Array.from({length:4},(_,i)=>nonce+'-'+i)]
    const forms=markers.flatMap(v=>[v,encodeURIComponent(v),JSON.stringify(v).slice(1,-1),Buffer.from(v).toString('base64'),Buffer.from(v).toString('base64url')])
    if(forms.some(v=>out.includes(v))||overflow)throw Error('Unsafe recovery output')
    if(timedOut||code!==expected){
      const labels=['empty seed','ordinary restart source','ordinary restart account identities','ordinary restart partition isolation','restart identities','backup source','retired and pending metadata','journal recovery finished','cookie scope','local storage scope','exact database cache and worker scope']
      const label=labels.find(value=>out.includes('AS2 recovery: '+value))??(out.includes('AS2 recovery view timeout')?'view timeout':undefined)
      throw Error('Recovery phase '+name+' failed (exit '+code+'); '+(label??(timedOut?'deadline exceeded':'unclassified failure')))
    }
    if(!out.includes('AS2 recovery '+name+' PASS'))throw Error('Missing recovery evidence')
    if(name==='interrupt'&&!out.includes('AS2 ordinary four-account restart exact storage and workers PASS'))throw Error('Missing ordinary restart evidence')
    if(expected===0){const result=JSON.parse(await readFile(join(profile,'isolation-result.json'),'utf8'));if(!result.ok||!result.shutdown||result.portable)throw Error('Recovery shutdown not verified')}
    if(name==='interrupt')console.log('AS2 ordinary four-account restart exact storage and workers PASS')
    console.log('AS2 recovery '+name+' PASS')
  }finally{clearTimeout(timeout)}
}
try{
  await mkdir(profile)
  server.listen(0,'127.0.0.1');await once(server,'listening')
  const url='http://127.0.0.1:'+server.address().port+'/'
  await writeFile(join(temp,'privacy-restart.json'),JSON.stringify({nonce,url}),{flag:'wx'})
  await phase('seed',0)
  await phase('interrupt',73)
  // Deliberately restore old valid metadata via the backup path while the journal remains.
  const journal=JSON.parse(await readFile(join(profile,'workspace.retired-accounts.json'),'utf8'))
  if(journal.entries.length!==2||!journal.entries.some(e=>e[1]==='pending')||!journal.entries.some(e=>e[1]==='clear-pending'))throw Error('Seed did not interrupt at intended boundary')
  await writeFile(join(profile,'workspace.store.json'),'synthetic corrupt primary')
  await phase('check',0)
  const result=JSON.parse(await readFile(join(profile,'isolation-result.json'),'utf8'))
  if(!result.ok||!result.shutdown||result.portable)throw Error('Recovery shutdown not verified')
  console.log('AS2 interrupted deletion and clear, backup recovery, targeted storage removal and neighbor retention PASS')
}finally{server.closeAllConnections();server.close();await rm(temp,{recursive:true,force:true,maxRetries:5,retryDelay:500})}
