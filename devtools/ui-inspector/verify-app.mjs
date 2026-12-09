import {mkdtemp,mkdir,rm,readFile,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {basename,join,resolve} from 'node:path'
import {spawn} from 'node:child_process'
import {launchEnvironment} from './launch-policy.mjs'
if(process.platform!=='win32')throw Error('DI1 application test currently requires Windows isolated portable profile')
// DI4: test actual ordinary dev and preview first, with fresh separate profiles.
await import('./verify-ordinary.mjs')
const profile=await mkdtemp(join(tmpdir(),'idleproject-di1-'))
const outRoot=resolve('out')
await mkdir(outRoot,{recursive:true})
const output=await mkdtemp(join(outRoot,'di1-app-probe-'))
const cache=join(outRoot,basename(profile)+'-vite-cache')
let succeeded=false
try {
  // A unique cache is mandatory for every run, not a warmed previous fixture.
  await mkdir(cache)
  const pkg=JSON.parse(await readFile('package.json','utf8'))
  await writeFile(join(output,'package.json'),JSON.stringify({name:pkg.name,version:pkg.version,type:'module',main:'main/index.js'}))
  const env=launchEnvironment(process.env,profile)
  env.IDLEPROJECT_DI1_FIXTURE='1'
  env.IDLEPROJECT_VERIFY_RESULT='1'
  const cli=resolve('node_modules/electron-vite/bin/electron-vite.js')
  const child=spawn(process.execPath,[cli,'dev','--config','devtools/ui-inspector/fixtures/verify-app.config.mjs','--mode','development','--outDir',output,'--entry',output,'--','--verify-isolation'],{env,stdio:['ignore','pipe','pipe'],windowsHide:true})
  let marker=false,tail=''
  child.stdout.on('data',data=>{
    process.stdout.write(data)
    tail=(tail+data.toString()).slice(-4096)
    if(tail.includes('DI1 APP PASS:'))marker=true
  })
  child.stderr.pipe(process.stderr)
  let timedOut=false
  const timeout=setTimeout(()=>{timedOut=true;child.kill()},120_000)
  try {
    const code=await new Promise((ok,reject)=>{child.once('error',reject);child.once('exit',ok)})
    if(timedOut||code!==0||!marker)throw Error('DI1 app verification incomplete, exit '+code)
    succeeded=true
  } finally {clearTimeout(timeout)}
} finally {
  if(succeeded){
    await rm(profile,{recursive:true,force:true,maxRetries:5,retryDelay:500})
    await rm(output,{recursive:true,force:true,maxRetries:5,retryDelay:500})
    await rm(cache,{recursive:true,force:true,maxRetries:5,retryDelay:500})
  } else console.error('Preserved disposable test profile/build/cache:',profile,output,cache)
}
