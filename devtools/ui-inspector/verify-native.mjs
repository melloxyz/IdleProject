import {build} from 'vite'
import {mkdtemp,mkdir,writeFile,copyFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {spawn} from 'node:child_process'
import {createRequire} from 'node:module'
import {launchEnvironment} from './launch-policy.mjs'
const require=createRequire(import.meta.url)
const root=await mkdtemp(join(tmpdir(),'idleproject-di1-native-'))
try {
  await mkdir(join(root,'profile'))
  await build({configFile:false,root:resolve('devtools/ui-inspector/fixtures'),base:'./',
    define:{'import.meta.env.DEV':'true','import.meta.env.IDLEPROJECT_DI1':'true'},
    build:{outDir:join(root,'site'),emptyOutDir:false,minify:false}})
  await copyFile(resolve('devtools/ui-inspector/fixtures/main.mjs'),join(root,'main.mjs'))
  await writeFile(join(root,'package.json'),JSON.stringify({name:'di1-native-fixture',version:'1.0.0',type:'module',main:'main.mjs'}))
  const env=launchEnvironment(process.env,root)
  delete env.PORTABLE_EXECUTABLE_DIR
  const child=spawn(require('electron'),[root],{env,stdio:'inherit',windowsHide:true})
  const timeout=setTimeout(()=>child.kill(),60_000)
  try {
    const code=await new Promise((ok,reject)=>{child.once('error',reject);child.once('exit',ok)})
    if(code!==0)throw Error('DI1 native fixture exit '+code)
  } finally {clearTimeout(timeout)}
} finally {await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:500})}
