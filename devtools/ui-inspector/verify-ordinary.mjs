// Runs actual normal dev and preview shells in fresh disposable profiles.
import {mkdtemp,mkdir,rm,readFile,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {basename,join,resolve} from 'node:path'
import {spawn} from 'node:child_process'
import {launchEnvironment} from './launch-policy.mjs'
if(process.platform!=='win32')throw Error('DI4 ordinary fixture requires Windows portable profile')
const outRoot=resolve('out')
await mkdir(outRoot,{recursive:true})
const pkg=JSON.parse(await readFile('package.json','utf8'))
for(const [command,mode,expected] of [['dev','development','http:'],['preview','production','file:']]){
  const profile=await mkdtemp(join(tmpdir(),'idleproject-di1-'))
  const output=await mkdtemp(join(outRoot,'di4-ordinary-probe-'))
  const cache=join(outRoot,basename(profile)+'-vite-cache')
  let succeeded=false
  try{
    await mkdir(cache)
    await writeFile(join(output,'package.json'),JSON.stringify({name:pkg.name,version:pkg.version,type:'module',main:'main/index.js'}))
    const env=launchEnvironment(process.env,profile)
    env.IDLEPROJECT_DI1_FIXTURE='1'
    env.IDLEPROJECT_VERIFY_RESULT='1'
    const child=spawn(process.execPath,[resolve('node_modules/electron-vite/bin/electron-vite.js'),command,'--config','devtools/ui-inspector/fixtures/verify-ordinary.config.mjs','--mode',mode,'--outDir',output,'--entry',output,'--','--verify-isolation'],{env,stdio:['ignore','pipe','pipe'],windowsHide:true})
    let marker=false,tail='',timedOut=false
    child.stdout.on('data',data=>{process.stdout.write(data);tail=(tail+data.toString()).slice(-4096);if(tail.includes('DI4 ORDINARY PASS: '+expected))marker=true})
    child.stderr.pipe(process.stderr)
    const timeout=setTimeout(()=>{timedOut=true;child.kill()},120_000)
    try{
      const code=await new Promise((ok,reject)=>{child.once('error',reject);child.once('exit',ok)})
      if(timedOut||code!==0||!marker)throw Error('DI4 '+command+' verification incomplete, exit '+code)
      succeeded=true
    }finally{clearTimeout(timeout)}
  }finally{
    if(succeeded){
      for(const path of [profile,output,cache])await rm(path,{recursive:true,force:true,maxRetries:5,retryDelay:500})
    }else console.error('Preserved DI4 disposable profile/build/cache:',profile,output,cache)
  }
}
