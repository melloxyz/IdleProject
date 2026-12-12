import {spawn,execFileSync} from 'node:child_process'
import {createRequire} from 'node:module'
import {mkdtemp,mkdir,readFile,lstat,readdir,realpath,rm,writeFile} from 'node:fs/promises'
import {tmpdir,freemem} from 'node:os'
import {join,resolve} from 'node:path'
import {summarizeIdleShell} from './idle-shell-evidence.mjs'
const [destination,...extra]=process.argv.slice(2)
if(!destination||extra.length)throw Error('Expected fresh idle shell report path')
if(freemem()<4*1024**3)throw Error('Insufficient development test headroom, not an application requirement')
const require=createRequire(import.meta.url),version=JSON.parse(await readFile('package.json','utf8')).version
const root=await mkdtemp(join(await realpath(tmpdir()),'ip-iso-')),profile=join(root,'profile')
async function storageSize(path){
 let entries=0,bytes=0
 async function walk(p){
  const s=await lstat(p)
  if(s.isSymbolicLink()||(!s.isFile()&&!s.isDirectory()))throw Error('Unexpected isolated profile entry')
  if(++entries>20000)throw Error('Profile inventory limit')
  if(s.isDirectory())for(const name of await readdir(p))await walk(join(p,name))
  else bytes+=s.size
 }
 await walk(path)
 return bytes
}
let result
try{
 await mkdir(profile)
 const env=Object.fromEntries(Object.entries(process.env).filter(([key])=>!/^(idleproject_|electron_|portable_executable_dir$|node_options$|node_env$|gh_token$|github_token$)/i.test(key)))
 Object.assign(env,{IDLEPROJECT_VERIFY_RESULT:'1',IDLEPROJECT_VERIFY_PROFILE:profile,IDLEPROJECT_VERIFY_PERFORMANCE:'1',IDLEPROJECT_AS4_IDLE_SHELL:'1'})
 const started=performance.now(),child=spawn(require('electron'),[resolve('.'),'--verify-isolation'],{env,cwd:resolve('.'),stdio:['ignore','pipe','pipe'],windowsHide:true,detached:process.platform!=='win32'})
 let readyMs=null,doneMs=null,tail='',size=0,timedOut=false,overflow=false
 const stop=()=>{
  if(!child.pid)return
  try{if(process.platform==='win32')execFileSync('taskkill',['/PID',String(child.pid),'/T','/F'],{stdio:'ignore',timeout:15000,windowsHide:true});else process.kill(-child.pid,'SIGKILL')}catch{child.kill()}
 }
 for(const stream of [child.stdout,child.stderr])stream.on('data',b=>{
  size+=b.length
  if(size>1024*1024){if(!overflow){overflow=true;stop()}return}
  if(stream!==child.stdout)return
  tail=(tail+b.toString()).slice(-4096)
  if(readyMs===null&&tail.includes('AS4_IDLE_SHELL_READY'))readyMs=performance.now()-started
  if(doneMs===null&&tail.includes('AS4_IDLE_SHELL_DONE'))doneMs=performance.now()-started
 })
 const timer=setTimeout(()=>{timedOut=true;stop()},90000)
 let code
 try{code=await new Promise((ok,reject)=>{child.once('error',reject);child.once('close',ok)})}finally{clearTimeout(timer)}
 const durationMs=performance.now()-started
 if(code!==0||timedOut||overflow||readyMs===null||doneMs===null||doneMs<=readyMs)throw Error('Idle shell process or timing evidence failed')
 const read=async file=>{
  const p=join(profile,file),s=await lstat(p)
  if(!s.isFile()||s.isSymbolicLink()||s.size>65536)throw Error('Invalid idle shell evidence')
  return JSON.parse(await readFile(p,'utf8'))
 }
 const report=await read('idle-shell-result.json'),shutdown=await read('isolation-result.json')
 summarizeIdleShell(report)
 if(report.version!==version||shutdown.version!==version||shutdown.ok!==true||shutdown.shutdown!==true||shutdown.portable!==false)throw Error('Idle shell version or graceful shutdown mismatch')
 result={readyMs,shutdownMs:durationMs-doneMs,storageBytes:await storageSize(profile),report}
}finally{await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:500})}
await writeFile(resolve(destination),JSON.stringify(result)+'\n',{flag:'wx'})
console.log('Idle shell proxy: 20 samples, zero game sessions, graceful shutdown PASS')
