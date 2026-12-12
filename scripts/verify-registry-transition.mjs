// Cross-version SOURCE registry compatibility. Never treats this as packaged updater evidence.
import {execFileSync} from 'node:child_process'
import {createRequire} from 'node:module'
import {createHash} from 'node:crypto'
import {mkdtemp,mkdir,readFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {compareVersions,releaseChannel} from './release-policy.mjs'
const require=createRequire(import.meta.url)
const esbuild=createRequire(require.resolve('vite/package.json'))('esbuild')
const [tag,sha,...extra]=process.argv.slice(2)
if(!tag||!/^v[0-9]+\.[0-9]+\.[0-9]+$/.test(tag)||tag.trim()!==tag||!sha||sha.length!==40||!/^[a-f0-9]{40}$/.test(sha)||extra.length)throw Error('Expected exact stable baseline tag and commit')
const root=resolve('.')
const git=(...args)=>execFileSync('git',args,{encoding:'utf8',windowsHide:true,timeout:30000}).trim()
if(git('rev-parse','refs/tags/'+tag+'^{commit}')!==sha)throw Error('Baseline tag does not match commit')
const candidateVersion=JSON.parse(await readFile(join(root,'package.json'),'utf8')).version
if(releaseChannel(candidateVersion)!=='stable'||compareVersions(candidateVersion,tag.slice(1))<=0)throw Error('Expected a newer stable candidate version')
const commit=git('rev-parse','HEAD')
const clean=git('--no-optional-locks','status','--porcelain=v1')===''
const temp=await mkdtemp(join(tmpdir(),'ip-as4-registry-transition-'))
const baseline=join(temp,'baseline'),profile=join(temp,'profile')
const fixture=[
 "import assert from 'node:assert/strict'",
 "import {writeFile,readFile} from 'node:fs/promises'",
 "import {join} from 'node:path'",
 "import {ExtensionRegistry,REGISTRY_FILE} from './src/main/extensions/registry'",
 "const [phase,profile,version]=process.argv.slice(2)",
 "const id='example.synthetic',origin='https://fixture.invalid',a='a0b1c2d3-e4f5-4678-9abc-0123456789ab',b='b0b1c2d3-e4f5-4678-9abc-0123456789ab'",
 "const open=()=>ExtensionRegistry.open(profile,version,id=>[a,b].includes(id)?origin:undefined)",
 "let registry=await open()",
 "if(phase==='seed'){",
 "  assert.deepEqual(registry.list(),[])",
 "  const file=join(profile,'fixture.idleext')",
 "  const manifest={schemaVersion:1,id,version:'1.0.0',engine:'>=0.4.0 <1.0.0',name:{en:'Synthetic'},description:{en:'Transition fixture'},scope:{kind:'game',origins:[origin]},permissions:['panel.render'],files:[]}",
 "  await writeFile(file,JSON.stringify({format:1,entries:[{path:'manifest.json',base64:Buffer.from(JSON.stringify(manifest)).toString('base64')}]}),{flag:'wx'})",
 "  const review=await registry.review(file);await registry.install(file,review)",
 "  for(const account of [a,b])await registry.enable(id,account,origin,['panel.render'],review.digest)",
 "  assert.ok(registry.authority(id,a));assert.ok(registry.authority(id,b))",
 "  await registry.disable(id,a)",
 "}else if(phase!=='baseline-check'&&phase!=='candidate-check')throw Error('Unknown phase')",
 "registry=await open()",
 "assert.equal(registry.authority(id,a),null);assert.deepEqual(registry.authority(id,b)?.permissions,['panel.render'])",
 "assert.equal(registry.list().length,1);assert.equal(registry.list()[0].manifest.id,id)",
 "if(phase==='candidate-check'){",
 "  const digest=registry.list()[0].digest;await registry.enable(id,a,origin,['panel.render'],digest)",
 "  registry=await open();assert.ok(registry.authority(id,a));assert.ok(registry.authority(id,b))",
 "}",
 "assert.ok(await readFile(join(profile,REGISTRY_FILE)))",
 "console.log('registry-transition '+phase+' PASS')"
].join('\n')
const hash=async p=>createHash('sha256').update(await readFile(p)).digest('hex')
async function bundle(source,name){
  const out=join(temp,name+'.mjs')
  await esbuild.build({stdin:{contents:fixture,resolveDir:source,sourcefile:'registry-transition-fixture.ts',loader:'ts'},bundle:true,platform:'node',format:'esm',outfile:out,alias:{'@shared':join(source,'src/shared')}})
  return {path:out,sha256:await hash(out)}
}
function phase(bundle,phase,version){
  let out
  try{out=execFileSync(process.execPath,[bundle.path,phase,profile,version],{encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:30000,maxBuffer:1024*1024,windowsHide:true})}
  catch{throw Error('Registry source transition '+phase+' failed')}
  if(out.trim()!=='registry-transition '+phase+' PASS')throw Error('Registry source transition evidence missing')
  console.log(out.trim())
}
try{
  await mkdir(baseline);await mkdir(profile)
  const archive=join(temp,'baseline.tar')
  execFileSync('git',['archive','--format=tar','--output='+archive,sha,'src','package.json'],{stdio:'ignore',timeout:30000,windowsHide:true})
  execFileSync('tar',['-xf',archive,'-C',baseline],{stdio:'ignore',timeout:30000,windowsHide:true})
  if(JSON.parse(await readFile(join(baseline,'package.json'),'utf8')).version!==tag.slice(1))throw Error('Baseline version mismatch')
  const old=await bundle(baseline,'old'),next=await bundle(root,'next')
  if(old.sha256===next.sha256)throw Error('Expected distinct source bundles')
  phase(old,'seed',tag.slice(1))
  phase(old,'baseline-check',tag.slice(1))
  phase(next,'candidate-check',candidateVersion)
  if(await hash(old.path)!==old.sha256||await hash(next.path)!==next.sha256)throw Error('Source bundle changed')
  console.log(JSON.stringify({schemaVersion:1,suite:'registry-source-transition',packaged:false,ok:true,platform:process.platform,arch:process.arch,previous:{version:tag.slice(1),commit:sha,bundleSha256:old.sha256},candidate:{version:candidateVersion,commit,clean,bundleSha256:next.sha256},checks:['completed-revocation-retained','neighbor-consent-retained','explicit-reconsent'],notRun:['packaged-upgrade','interrupted-cross-version-revocation']}))
}finally{await rm(temp,{recursive:true,force:true,maxRetries:5,retryDelay:500})}
