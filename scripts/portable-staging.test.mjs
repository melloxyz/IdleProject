import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {mkdtemp,mkdir,readFile,writeFile,readdir,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {stageVerifiedPortableFile} from './release-trust.mjs'
const bytes=Buffer.from('synthetic complete artifact, never executed')
const digest=createHash('sha256').update(bytes).digest('hex')
async function fixture(fn){
 const root=await mkdtemp(join(tmpdir(),'ip-as4-stage-'))
 try{
  const source=join(root,'download.exe'),dir=join(root,'installed'),destination=join(dir,'new.exe')
  await mkdir(dir);await writeFile(source,bytes);await writeFile(join(dir,'old.exe'),'prior');await mkdir(join(dir,'IdleProject-data'));await writeFile(join(dir,'IdleProject-data','session'),'retained')
  await fn({source,destination,dir})
  assert.equal(await readFile(join(dir,'old.exe'),'utf8'),'prior')
  assert.equal(await readFile(join(dir,'IdleProject-data','session'),'utf8'),'retained')
  assert.ok(!(await readdir(dir)).some(n=>n.startsWith('.idleproject-stage-')))
 }finally{await rm(root,{recursive:true,force:true})}
}
test('partial copy / disk-full failure leaves no final executable and cleans only owned staging',()=>fixture(async({source,destination,dir})=>{
 const copy=async(_source,partial)=>{await writeFile(partial,'partial');assert.ok(!(await readdir(dir)).includes('new.exe'));throw Object.assign(Error('synthetic disk full'),{code:'ENOSPC'})}
 await assert.rejects(stageVerifiedPortableFile(source,destination,digest,{copy}),{code:'ENOSPC'})
 assert.ok(!(await readdir(dir)).includes('new.exe'))
}))
test('changed bytes are rejected before publishing and destination remains absent',()=>fixture(async({source,destination,dir})=>{
 await assert.rejects(stageVerifiedPortableFile(source,destination,digest,{copy:async(_source,partial)=>writeFile(partial,'modified')}),/digest mismatch/)
 assert.ok(!(await readdir(dir)).includes('new.exe'))
}))
test('verified bytes publish exclusively; collision cannot overwrite an existing file',()=>fixture(async({source,destination})=>{
 await stageVerifiedPortableFile(source,destination,digest)
 assert.deepEqual(await readFile(destination),bytes)
 await assert.rejects(stageVerifiedPortableFile(source,destination,digest))
 assert.deepEqual(await readFile(destination),bytes)
}))
test('pre-publication failure preserves installed state and removes incomplete staging',()=>fixture(async({source,destination,dir})=>{
 await assert.rejects(stageVerifiedPortableFile(source,destination,digest,{publish:async()=>{throw Error('synthetic interruption')}}),/synthetic interruption/)
 assert.ok(!(await readdir(dir)).includes('new.exe'))
}))

test('Windows non-overwriting move fallback preserves existing files', {skip:process.platform!=='win32'},()=>fixture(async({destination,dir})=>{
 const {publishPortableFile}=await import('./release-trust.mjs')
 const unsupported=async()=>{throw Object.assign(Error('synthetic unsupported hard link'),{code:'ENOTSUP'})}
 const partial=join(dir,'fallback.partial')
 await writeFile(partial,bytes)
 await publishPortableFile(partial,destination,unsupported)
 assert.deepEqual(await readFile(destination),bytes)
 assert.ok(!(await readdir(dir)).includes('fallback.partial'))
 await writeFile(partial,'other')
 await assert.rejects(publishPortableFile(partial,destination,unsupported))
 assert.deepEqual(await readFile(destination),bytes)
 assert.equal(await readFile(partial,'utf8'),'other')
}))
test('actual child termination during copy cannot expose the final executable',async()=>{
 const {spawn}=await import('node:child_process')
 const root=await mkdtemp(join(tmpdir(),'ip-as4-stage-kill-'))
 let child
 try{
  const source=join(root,'download.exe'),destination=join(root,'new.exe')
  await writeFile(source,bytes)
  const code=[
   'import {writeFile} from "node:fs/promises"',
   'import {stageVerifiedPortableFile} from '+JSON.stringify(new URL('./release-trust.mjs',import.meta.url).href),
   'await stageVerifiedPortableFile(process.argv[1],process.argv[2],process.argv[3],{copy:async(_source,partial)=>{await writeFile(partial,"partial");process.send("copy-boundary");await new Promise(()=>setInterval(()=>{},1000))}})'
  ].join('\n')
  child=spawn(process.execPath,['--input-type=module','-e',code,source,destination,digest],{stdio:['ignore','ignore','ignore','ipc'],windowsHide:true})
  let boundary=false
  child.on('message',message=>{if(message==='copy-boundary'){boundary=true;child.kill('SIGKILL')}})
  const timer=setTimeout(()=>child.kill('SIGKILL'),10000)
  try{
   const exit=await new Promise((ok,reject)=>{child.once('error',reject);child.once('close',(code,signal)=>ok({code,signal}))})
   assert.ok(boundary&&(exit.code!==0||exit.signal!==null))
  }finally{clearTimeout(timer)}
  const names=await readdir(root)
  assert.ok(!names.includes('new.exe'))
  const pending=names.filter(n=>n.startsWith('.idleproject-stage-'))
  assert.equal(pending.length,1)
  assert.deepEqual(await readdir(join(root,pending[0])),['download.partial'])
  assert.equal(await readFile(join(root,pending[0],'download.partial'),'utf8'),'partial')
  assert.deepEqual(await readFile(source),bytes)
 }finally{if(child&&child.exitCode===null&&child.signalCode===null)child.kill();await rm(root,{recursive:true,force:true})}
})
test('published file failing final integrity check is removed without touching prior files',()=>fixture(async({source,destination,dir})=>{
 const {link}=await import('node:fs/promises')
 await assert.rejects(stageVerifiedPortableFile(source,destination,digest,{publish:async(partial,dest)=>{await link(partial,dest);await writeFile(dest,'corrupt')}}),/Published staged executable digest mismatch/)
 assert.ok(!(await readdir(dir)).includes('new.exe'))
}))
