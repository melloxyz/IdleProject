import {spawn} from 'node:child_process'
import {mkdtemp,mkdir,readFile,writeFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {randomBytes} from 'node:crypto'
import {createRequire} from 'node:module'
const require=createRequire(import.meta.url)
const root=await mkdtemp(join(tmpdir(),'be1-native-'))
const profile=join(root,'profile')
const nonce=randomBytes(16).toString('hex')
const version=JSON.parse(await readFile(new URL('../package.json',import.meta.url),'utf8')).version
let ok=false
try{
  await mkdir(profile)
  await writeFile(join(root,'fixture.json'),JSON.stringify({nonce,version,mode:"primary"}),{flag:'wx'})
  const env={...process.env,IDLEPROJECT_VERIFY_RESULT:'1',IDLEPROJECT_VERIFY_PROFILE:profile,IDLEPROJECT_BROWSER_EXTENSION_NONCE:nonce}
  for(const key of ['ELECTRON_RUN_AS_NODE','PORTABLE_EXECUTABLE_DIR','IDLEPROJECT_VERIFY_PERFORMANCE','ELECTRON_RENDERER_URL'])delete env[key]
  console.log('Disposable browser extension fixture: '+root)
  const child=spawn(require('electron'),[resolve('.'),'--verify-isolation','--verify-browser-extensions','--verify-browser-extensions-primary'],{env,stdio:'inherit',windowsHide:true})
  let timedOut=false
  const timer=setTimeout(()=>{timedOut=true;child.kill()},120000)
  try{
    const code=await new Promise((resolve,reject)=>{child.once('error',reject);child.once('exit',resolve)})
    if(timedOut||code!==0)throw Error('Browser extension fixture exit: '+code+' timeout='+timedOut)
    const result=JSON.parse(await readFile(join(profile,'browser-extension-primary-result.json'),'utf8'))
    for(const key of ['ok','simultaneousMods','clearSession','accountDelete','reverseClearGuard','tabDelete','importHome','updaterResume','expiryResume','quit','quitWaitsForClear'])if(result[key]!==true)throw Error('Missing native evidence: '+key)
    if(result.platform!==process.platform||result.macWindowReopen!==(process.platform==='darwin'?true:null)||
      result.linuxLastWindowClose!==(process.platform==='linux'?true:null))throw Error('Missing or mislabeled native platform lifecycle evidence')
    const shutdown=JSON.parse(await readFile(join(profile,'isolation-result.json'),'utf8'));if(!shutdown.ok||!shutdown.shutdown||shutdown.portable)throw Error('Missing real primary shutdown evidence')
    console.log(JSON.stringify(result))
    ok=true
  }finally{clearTimeout(timer)}
}finally{
  if(ok)await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:500})
  else console.error('Failed synthetic fixture preserved: '+root)
}
