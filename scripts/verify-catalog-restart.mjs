import { spawn } from 'node:child_process'
import { mkdtemp,mkdir,copyFile,readFile,writeFile,rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join,resolve,basename } from 'node:path'
import { createRequire } from 'node:module'
import { randomBytes } from 'node:crypto'
const require=createRequire(import.meta.url)

export async function verifyCatalogRestart(artifact,portable) {
  const root=await mkdtemp(join(tmpdir(),'idleproject-catalog-restart-'))
  const profile=join(root,portable?'IdleProject-data':'profile')
  try {
    await mkdir(profile)
    const version=JSON.parse(await readFile(new URL('../package.json',import.meta.url),'utf8')).version
    const nonce=randomBytes(16).toString('hex')
    await writeFile(join(root,'restart-fixture.json'),JSON.stringify({nonce,portable,version}),{flag:'wx'})
    let executable=artifact?resolve(artifact):require('electron')
    if(portable) {
      if(!artifact || process.platform!=='win32')throw Error('Expected Windows portable artifact')
      const copy=join(root,basename(executable))
      await copyFile(executable,copy)
      executable=copy
    }
    const env={...process.env,IDLEPROJECT_VERIFY_RESULT:'1',IDLEPROJECT_CATALOG_RESTART_NONCE:nonce}
    delete env.ELECTRON_RUN_AS_NODE
    delete env.PORTABLE_EXECUTABLE_DIR
    delete env.IDLEPROJECT_VERIFY_PROFILE
    delete env.IDLEPROJECT_VERIFY_PERFORMANCE
    if(!portable)env.IDLEPROJECT_VERIFY_PROFILE=profile
    for(const phase of ['seed','check']) {
      await rm(join(profile,'isolation-result.json'),{force:true})
      await rm(join(profile,'catalog-restart-result.json'),{force:true})
      const args=[...(artifact?[]:[resolve('.')]),'--verify-isolation','--verify-catalog-restart-'+phase]
      const child=spawn(executable,args,{env,stdio:'inherit',windowsHide:true})
      const timeout=setTimeout(()=>child.kill(),120000)
      try {
        const code=await new Promise((ok,reject)=>{child.once('error',reject);child.once('exit',ok)})
        if(code!==0)throw Error('Catalog restart '+phase+' exit: '+code)
        const result=JSON.parse(await readFile(join(profile,'catalog-restart-result.json'),'utf8'))
        const shutdown=JSON.parse(await readFile(join(profile,'isolation-result.json'),'utf8'))
        if(!result.ok || result.nonce!==nonce || result.phase!==phase || result.accounts!==3 || result.version!==version || !shutdown.shutdown || shutdown.portable!==portable)throw Error('Catalog restart result mismatch')
      } finally {clearTimeout(timeout)}
    }
    console.log('Verified catalog accounts across two full Electron processes; portable='+portable)
  } finally {await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:500})}
}
