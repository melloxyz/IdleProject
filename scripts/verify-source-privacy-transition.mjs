// A previous tagged source build produces the real durable account journal.
// The candidate native application consumes it; this is not a released-binary upgrade.
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {createReadStream} from 'node:fs'
import {mkdtemp,mkdir,lstat,realpath,readFile,symlink,unlink,rmdir,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,resolve,dirname} from 'node:path'
import {createRequire} from 'node:module'
import {verifyPrivacyRestart} from './verify-privacy-restart.mjs'
import {recoveryPhaseIdentity} from './privacy-transition-evidence.mjs'
const [tag,commit,artifact,expectedHash,expectedArchiveHash,destination,...extra]=process.argv.slice(2)
if(!tag||!/^v[0-9]+\.[0-9]+\.[0-9]+$/.test(tag)||!commit||commit.length!==40||!/^[a-f0-9]{40}$/.test(commit)||!artifact||!expectedHash||expectedHash.length!==64||!/^[a-f0-9]{64}$/.test(expectedHash)||!expectedArchiveHash||expectedArchiveHash.length!==64||!/^[a-f0-9]{64}$/.test(expectedArchiveHash)||!destination||extra.length)throw Error('Expected exact baseline tag/commit, candidate installed-payload executable, executable and ASAR SHA256, and fresh evidence path')
const root=resolve('.'),require=createRequire(import.meta.url)
const git=(...args)=>execFileSync('git',args,{encoding:'utf8',windowsHide:true,timeout:30000,maxBuffer:8*1024*1024}).trim()
const status=()=>git('--no-optional-locks','status','--porcelain=v1','--untracked-files=all')
const initial={commit:git('rev-parse','HEAD'),status:status()}
const version=JSON.parse(await readFile(join(root,'package.json'),'utf8')).version
const previous={version:tag.slice(1),commit,packaged:false,portable:false},next={version,commit:initial.commit,packaged:true,portable:false}
recoveryPhaseIdentity(previous,next,'check')
if(git('rev-parse','refs/tags/'+tag+'^{commit}')!==commit)throw Error('Baseline tag mismatch')
const candidate=resolve(artifact),candidateArchive=join(dirname(candidate),'resources','app.asar')
async function digest(path){
 const stat=await lstat(path)
 if(!stat.isFile()||stat.isSymbolicLink()||stat.size<1)throw Error('Expected regular input')
 const h=createHash('sha256')
 for await(const chunk of createReadStream(path))h.update(chunk)
 return h.digest('hex')
}
if(await digest(candidate)!==expectedHash||await digest(candidateArchive)!==expectedArchiveHash)throw Error('Candidate digest mismatch')
const temp=await mkdtemp(join(await realpath(tmpdir()),'ip-as4-source-transition-')),baseline=join(temp,'baseline'),link=join(baseline,'node_modules')
let linked=false,result
async function removeDependencyLink(){
 if(!(await lstat(link)).isSymbolicLink())throw Error('Expected owned dependency link')
 if(process.platform==='win32')await rmdir(link);else await unlink(link)
}
try{
 await mkdir(baseline)
 const archive=join(temp,'baseline.tar')
 execFileSync('git',['archive','--format=tar','--output='+archive,commit],{stdio:'ignore',timeout:60000,windowsHide:true})
 execFileSync('tar',['-xf',archive,'-C',baseline],{stdio:'ignore',timeout:60000,windowsHide:true})
 if(JSON.parse(await readFile(join(baseline,'package.json'),'utf8')).version!==previous.version)throw Error('Baseline source version mismatch')
 if(!(await readFile(join(baseline,'pnpm-lock.yaml'))).equals(await readFile(join(root,'pnpm-lock.yaml'))))throw Error('Cannot reuse dependencies with different lockfile')
 const deps=await realpath(join(root,'node_modules'))
 await symlink(deps,link,process.platform==='win32'?'junction':'dir');linked=true
 const bin=join(dirname(require.resolve('electron-vite/package.json')),'bin','electron-vite.js')
 const env={...process.env}
 for(const key of Object.keys(env))if(/^idleproject_|^electron_|^portable_executable_dir$|^node_options$/i.test(key))delete env[key]
 execFileSync(process.execPath,[bin,'build'],{cwd:baseline,env,stdio:['ignore','pipe','pipe'],timeout:120000,maxBuffer:8*1024*1024,windowsHide:true})
 const files=['out/main/index.js','out/preload/index.cjs','out/renderer/index.html']
 const hashes=Object.fromEntries(await Promise.all(files.map(async name=>[name,await digest(join(baseline,name))])))
 console.log('Exact previous tagged source build PASS')
 result=await verifyPrivacyRestart(candidate,false,{previous:{...previous,root:baseline},next})
 for(const name of files)if(await digest(join(baseline,name))!==hashes[name])throw Error('Baseline build changed')
 if(await digest(candidate)!==expectedHash||await digest(candidateArchive)!==expectedArchiveHash||git('rev-parse','HEAD')!==initial.commit||status()!==initial.status)throw Error('Transition identity changed')
 result={...result,previous:{...result.previous,buildHashes:hashes},next:{...next,sha256:expectedHash,archiveSha256:expectedArchiveHash,clean:initial.status===''}}
}finally{
 // Never traverse/delete the shared dependency target.
 if(linked)await removeDependencyLink()
 await rm(temp,{recursive:true,force:true,maxRetries:5,retryDelay:500})
}
await writeFile(resolve(destination),JSON.stringify(result)+'\n',{flag:'wx'})
console.log(JSON.stringify(result))
