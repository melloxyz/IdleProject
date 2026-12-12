// Fetch an immutable earlier stable release, never a mutable "latest" URL.
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {createReadStream} from 'node:fs'
import {mkdtemp,readFile,lstat,rm,realpath} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,resolve,basename} from 'node:path'
import {selectCatalogBaseline} from './catalog-baseline.mjs'
import {expectedArtifacts} from './artifact-security-gate.mjs'
const [mode,first,second,third,...extra]=process.argv.slice(2)
if(!['describe','probe','verify','distribution'].includes(mode)||extra.length||(mode==='describe'&&first)||(mode==='probe'&&(!first||!second||!third))||(['verify','distribution'].includes(mode)&&(!first||!second||third)))throw Error('Usage: describe | probe <target> <candidate> <report> | verify/distribution <report-dir> <manifest>')
const repository='melloxyz/IdleProject'
const git=(...args)=>execFileSync('git',args,{encoding:'utf8',windowsHide:true,timeout:30000,maxBuffer:1024*1024}).trim()
const gh=(...args)=>execFileSync('gh',args,{encoding:'utf8',windowsHide:true,timeout:180000,maxBuffer:1024*1024,stdio:['ignore','pipe','pipe']}).trim()
const version=JSON.parse(await readFile(new URL('../package.json',import.meta.url),'utf8')).version
const tag=selectCatalogBaseline(version,git('tag','--merged','HEAD').split(/\r?\n/)),sha=git('rev-parse','refs/tags/'+tag+'^{commit}')
if(sha===git('rev-parse','HEAD'))throw Error('Prior release must have distinct commit')
const release=JSON.parse(gh('release','view',tag,'--repo',repository,'--json','tagName,isDraft,isPrerelease'))
if(release.tagName!==tag||release.isDraft!==false||release.isPrerelease!==false)throw Error('Expected earlier published stable release')
const baseline={tag,sha,version:tag.slice(1)}
if(mode==='describe')console.log(JSON.stringify(baseline))
else{
 const temp=await mkdtemp(join(await realpath(tmpdir()),'ip-as4-baseline-'))
 try{
  const manifest=join(temp,'SHA256SUMS.txt')
  const download=['release','download',tag,'--repo',repository,'--dir',temp,'--pattern','SHA256SUMS.txt']
  if(mode==='probe'){
   const target=first,candidate=resolve(second),report=resolve(third),targets=expectedArtifacts(version)
   if(!Object.hasOwn(targets,target)||basename(candidate)!==targets[target].name||process.platform!==targets[target].platform||process.arch!==targets[target].arch)throw Error('Invalid native candidate target')
   const oldName=expectedArtifacts(baseline.version)[target].name
   download.push('--pattern',oldName)
   gh(...download)
   const stat=await lstat(candidate)
   if(!stat.isFile()||stat.isSymbolicLink()||stat.size<1)throw Error('Expected regular candidate')
   const hash=createHash('sha256')
   for await(const chunk of createReadStream(candidate))hash.update(chunk)
   execFileSync(process.execPath,[resolve('scripts/verify-catalog-artifact-transition.mjs'),target,join(temp,oldName),manifest,tag,sha,candidate,hash.digest('hex'),report],{stdio:'inherit',timeout:1200000,windowsHide:true})
  }else{
   gh(...download)
   execFileSync(process.execPath,[resolve('scripts/check-security-evidence.mjs'),mode==='distribution'?'distribution':'catalog',resolve(first),resolve(second),tag,sha,manifest],{stdio:'inherit',timeout:180000,windowsHide:true})
  }
 }finally{await rm(temp,{recursive:true,force:true,maxRetries:5,retryDelay:500})}
}
