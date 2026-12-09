import { mkdtempSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { launchEnvironment } from '../devtools/ui-inspector/launch-policy.mjs'

// Windows currently has the existing portable profile guard before the single-instance lock.
// Other platforms must not silently use the ordinary app profile.
if(process.platform!=='win32') throw new Error('DI1 isolated profile launch is currently Windows-only')
if(process.argv.length!==2) throw new Error('dev-inspect.mjs accepts no additional arguments')
const root=fileURLToPath(new URL('../',import.meta.url))
const cli=resolve(root,'node_modules/electron-vite/bin/electron-vite.js')
if(!existsSync(cli)) throw new Error('Install the project dependencies first')
const profile=mkdtempSync(join(tmpdir(),'idleproject-di1-'))
console.log('DI1 development only; fresh isolated portable profile:',profile)
const child=spawn(process.execPath,[cli,'dev','--config','devtools/ui-inspector/electron.vite.config.mjs','--mode','development'],{
  cwd:root,env:launchEnvironment(process.env,profile),stdio:'inherit',windowsHide:false
})
for(const signal of ['SIGINT','SIGTERM']) process.once(signal,()=>child.kill(signal))
child.on('error',()=>{console.error('Unable to start the development launcher');process.exitCode=1})
child.on('close',(code)=>{process.exitCode=code??1})
