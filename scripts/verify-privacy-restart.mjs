import {spawn,execFileSync} from 'node:child_process'
import {mkdtemp,mkdir,rm,readFile,writeFile,copyFile,realpath,lstat} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,resolve,basename} from 'node:path'
import {pathToFileURL} from 'node:url'
import {createRequire} from 'node:module'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {randomBytes} from 'node:crypto'
import {readPortableVerificationOutput} from './privacy-output.mjs'
import {recoveryPhaseIdentity,validateRecoveryJournal} from './privacy-transition-evidence.mjs'
const require=createRequire(import.meta.url)

export async function verifyPrivacyRestart(artifact,portable=false,transition){
  if(portable&&(!artifact||process.platform!=='win32'))throw Error('Expected Windows Portable artifact')
  const version=JSON.parse(await readFile(new URL('../package.json',import.meta.url),'utf8')).version
  if(transition){
    if(portable||transition.next.version!==version||transition.next.packaged!==!!artifact||!transition.previous.root)throw Error('Invalid source transition invocation')
    recoveryPhaseIdentity(transition.previous,transition.next,'check')
    if(JSON.parse(await readFile(join(transition.previous.root,'package.json'),'utf8')).version!==transition.previous.version)throw Error('Source transition baseline version mismatch')
  }
  const temp=await mkdtemp(join(await realpath(tmpdir()),'ip-iso-'))
  const profile=join(temp,portable?'IdleProject-data':'profile')
  const server=createServer((req,res)=>{res.setHeader('Cache-Control','no-store');if(req.url==='/worker.js'){res.writeHead(200,{'Content-Type':'application/javascript'});res.end('self.addEventListener("install",()=>self.skipWaiting());self.addEventListener("activate",e=>e.waitUntil(self.clients.claim()))');return}res.writeHead(200,{'Content-Type':'text/html'});res.end('<!doctype html><title>Recovery fixture</title>')})
  const nonce=randomBytes(16).toString('hex')
  let executable=artifact?resolve(artifact):require('electron')
  const marker=join(temp,'privacy-restart.json')
  const phases=[]
  const read=async file=>{
    const path=join(profile,file),stat=await lstat(path)
    if(!stat.isFile()||stat.isSymbolicLink()||stat.size>64*1024)throw Error('Invalid recovery evidence file')
    return JSON.parse(await readFile(path,'utf8'))
  }
  async function phase(name,expected,url){
    await rm(join(profile,'isolation-result.json'),{force:true})
    if(portable)for(const log of ['as2-portable-stdout.log','as2-portable-stderr.log'])await rm(join(temp,log),{force:true})
    const identity=transition?recoveryPhaseIdentity(transition.previous,transition.next,name):{version,packaged:!!artifact,portable}
    const oldSource=!!transition&&name!=='check'
    await writeFile(marker,JSON.stringify({nonce,url,phase:name,version:identity.version,packaged:identity.packaged,portable:identity.portable}),{flag:name==='seed'?'wx':'w'})
    const env={...process.env}
    for(const key of Object.keys(env))if(/^idleproject_|^electron_run_as_node$|^portable_executable_dir$/i.test(key))delete env[key]
    Object.assign(env,{IDLEPROJECT_VERIFY_RESULT:'1',IDLEPROJECT_PRIVACY_RESTART_NONCE:nonce})
    if(!portable)env.IDLEPROJECT_VERIFY_PROFILE=profile
    const child=spawn(oldSource?require('electron'):executable,[...(identity.packaged?[]:[oldSource?transition.previous.root:resolve('.')]),'--verify-isolation','--verify-account-privacy-restart-'+name],{env,stdio:['ignore','pipe','pipe'],windowsHide:true})
    let size=0,overflow=false,timedOut=false
    const buffers=[]
    const stop=()=>{
      if(process.platform==='win32'&&child.pid){
        try{execFileSync('taskkill',['/PID',String(child.pid),'/T','/F'],{stdio:'ignore',timeout:15000,windowsHide:true});return}catch{/* own child fallback */}
      }
      child.kill()
    }
    for(const stream of [child.stdout,child.stderr])stream.on('data',b=>{
      size+=b.length
      if(size>2*1024*1024){if(!overflow){overflow=true;stop()}}else buffers.push(b)
    })
    const timeout=setTimeout(()=>{timedOut=true;stop()},120000)
    try{
      const code=await new Promise((ok,reject)=>{child.once('error',reject);child.once('close',ok)})
      const appStreams=portable?await readPortableVerificationOutput(temp):[]
      const out=Buffer.concat(buffers).toString('utf8')+'\n'+appStreams.join('\n')
      const markers=[nonce,...Array.from({length:4},(_,i)=>nonce+'-'+i)]
      const forms=markers.flatMap(v=>[v,encodeURIComponent(v),JSON.stringify(v).slice(1,-1),Buffer.from(v).toString('base64'),Buffer.from(v).toString('base64url')])
      if(forms.some(v=>out.includes(v))||overflow)throw Error('Unsafe recovery output')
      if(timedOut||code!==expected){
        const labels=['empty seed','ordinary restart source','ordinary restart account identities','ordinary restart partition isolation','restart identities','backup source','retired and pending metadata','journal recovery finished','cookie scope','local storage scope','exact database cache and worker scope']
        const label=labels.find(value=>out.includes('AS2 recovery: '+value))??(out.includes('AS2 recovery view timeout')?'view timeout':undefined)
        throw Error('Recovery phase '+name+' failed (exit '+code+'); '+(label??(timedOut?'deadline exceeded':'unclassified failure')))
      }
      if(!out.split(/\r?\n/).includes('AS2 recovery '+name+' PASS'))throw Error('Missing recovery evidence')
      if(name==='interrupt'&&!out.split(/\r?\n/).includes('AS2 ordinary four-account restart exact storage and workers PASS'))throw Error('Missing ordinary restart evidence')
      if(expected===0){const result=await read('isolation-result.json');if(result.ok!==true||result.shutdown!==true||result.portable!==portable||result.version!==identity.version)throw Error('Recovery shutdown not verified')}
      if(name==='interrupt')console.log('AS2 ordinary four-account restart exact storage and workers PASS')
      phases.push(name)
      console.log('AS2 recovery '+name+' PASS')
    }finally{clearTimeout(timeout)}
  }
  try{
    await mkdir(profile)
    if(portable){const copy=join(temp,basename(executable));await copyFile(executable,copy);executable=copy}
    server.listen(0,'127.0.0.1');await once(server,'listening')
    const url='http://127.0.0.1:'+server.address().port+'/'
    await phase('seed',0,url)
    await phase('interrupt',73,url)
    const journal=await read('workspace.retired-accounts.json')
    validateRecoveryJournal(journal,await read('privacy-seed.json'))
    await writeFile(join(profile,'workspace.store.json'),'synthetic corrupt primary')
    await phase('check',0,url)
    console.log('AS2 interrupted deletion and clear, backup recovery, targeted storage removal and neighbor retention PASS')
    if(transition)return {schemaVersion:1,suite:'privacy-source-release-transition',ok:true,platform:process.platform,arch:process.arch,version,previous:{version:transition.previous.version,commit:transition.previous.commit,packaged:false},next:transition.next,phases,ordinaryRestart:true,outputScan:true,shutdown:true,checks:['interrupted-account-retirement','interrupted-session-clear','corrupt-primary-backup-recovery','targeted-storage-removal','neighbor-retention'],notRun:['released-binary-to-binary-upgrade','mod-revocation-transition']}
    return {schemaVersion:1,suite:'privacy-restart',ok:true,platform:process.platform,arch:process.arch,version,packaged:!!artifact,portable,phases,ordinaryRestart:true,outputScan:true,shutdown:true}
  }finally{server.closeAllConnections();server.close();await rm(temp,{recursive:true,force:true,maxRetries:5,retryDelay:500})}
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  const args=process.argv.slice(2)
  if(args.length>2||args.length===2&&args[1]!=='--portable'||args[0]?.startsWith('--'))throw Error('Usage: verify-privacy-restart.mjs [artifact [--portable]]')
  console.log(JSON.stringify(await verifyPrivacyRestart(args[0],args[1]==='--portable')))
}
