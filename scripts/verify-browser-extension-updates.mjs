import {spawn} from 'node:child_process'
import {mkdtemp,mkdir,readFile,writeFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {randomBytes} from 'node:crypto'
import {createRequire} from 'node:module'
const require=createRequire(import.meta.url)
const root=await mkdtemp(join(tmpdir(),'be1-native-')),profile=join(root,'profile')
const nonce=randomBytes(16).toString('hex'),version=JSON.parse(await readFile(new URL('../package.json',import.meta.url),'utf8')).version
let ok=false
try{
  await mkdir(profile)
  await writeFile(join(root,'fixture.json'),JSON.stringify({nonce,version,mode:'update'}),{flag:'wx'})
  const env={...process.env,IDLEPROJECT_VERIFY_RESULT:'1',IDLEPROJECT_VERIFY_PROFILE:profile,IDLEPROJECT_BROWSER_EXTENSION_NONCE:nonce}
  for(const key of ['ELECTRON_RUN_AS_NODE','PORTABLE_EXECUTABLE_DIR','IDLEPROJECT_VERIFY_PERFORMANCE','ELECTRON_RENDERER_URL'])delete env[key]
  console.log('Disposable two-process update fixture: '+root)
  for(const phase of ['seed','check']){
    const child=spawn(require('electron'),[resolve('.'),'--verify-isolation','--verify-browser-extensions','--verify-browser-extensions-update-'+phase],{env,stdio:'inherit',windowsHide:true})
    let timedOut=false
    const timer=setTimeout(()=>{timedOut=true;child.kill()},90000)
    try{
      const code=await new Promise((resolve,reject)=>{child.once('error',reject);child.once('exit',resolve)})
      if(timedOut||code!==0)throw Error('Browser extension update '+phase+' exit: '+code+' timeout='+timedOut)
      const result=JSON.parse(await readFile(join(profile,'browser-extension-update-'+phase+'.json'),'utf8'))
      for(const key of ['ok','accountIsolation','persistentSite','persistentExtension'])if(result[key]!==true)throw Error('Missing '+phase+' evidence: '+key)
      if(result.phase!==phase||result.version!==(phase==='seed'?'1.0.0':'1.1.0')||result.anonymousRequests!==(phase==='check'?3:2)||result.independentReopen!==(phase==='check')||result.signedRollback!==(phase==='check')||result.ownedCleanup!==(phase==='check')||result.preferenceReopen!==(phase==='check')||result.authPopup!==(phase==='check')||result.globalUninstall!==(phase==='check'))throw Error('Incorrect update evidence')
      console.log(JSON.stringify(result))
    }finally{clearTimeout(timer)}
  }
  ok=true
}finally{
  if(ok)await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:500})
  else console.error('Failed synthetic update fixture preserved: '+root)
}
