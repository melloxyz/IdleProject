import { strict as assert } from 'node:assert'
import { fork } from 'node:child_process'
import { createRequire } from 'node:module'
import { mkdtemp, mkdir, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve, basename } from 'node:path'

// Test-only bundle of the actual registry. Inject a pause around its atomic
// registry replacement, outside production code; the parent terminates the
// disposable child at that exact boundary.
const require=createRequire(import.meta.url)
const esbuild=createRequire(require.resolve('vite/package.json'))('esbuild')
const root=resolve('.')
const version=JSON.parse(await readFile(join(root,'package.json'),'utf8')).version
const temp=await mkdtemp(join(tmpdir(),'ip-as3-revoke-restart-'))
const bundle=join(temp,'fixture.mjs')
const fixtureSource=[
  "import {strict as assert} from 'node:assert'",
  "import {writeFile,readFile} from 'node:fs/promises'",
  "import {join} from 'node:path'",
  "import {ExtensionRegistry,REGISTRY_FILE,REVOCATION_FILE} from './src/main/extensions/registry'",
  "const [phase,root,version]=process.argv.slice(2)",
  "const id='example.synthetic', origin='https://fixture.invalid'",
  "const a='a0b1c2d3-e4f5-4678-9abc-0123456789ab', b='b0b1c2d3-e4f5-4678-9abc-0123456789ab'",
  "const open=()=>ExtensionRegistry.open(root,version,account=>[a,b].includes(account)?origin:undefined)",
  "const registry=await open()",
  "if(phase==='seed'){",
  "  const manifest={schemaVersion:1,id,version:'1.0.0',engine:'>=0.4.0 <1.0.0',name:{en:'Synthetic'},description:{en:'Fixture'},scope:{kind:'game',origins:[origin]},permissions:['panel.render'],files:[]}",
  "  const file=join(root,'fixture.idleext')",
  "  await writeFile(file,JSON.stringify({format:1,entries:[{path:'manifest.json',base64:Buffer.from(JSON.stringify(manifest)).toString('base64')}]}))",
  "  const review=await registry.review(file);await registry.install(file,review)",
  "  for(const account of [a,b])await registry.enable(id,account,origin,['panel.render'],review.digest)",
  "  assert.ok(registry.authority(id,a));assert.ok(registry.authority(id,b))",
  "}else if(phase==='before'||phase==='after'){",
  "  assert.ok(registry.authority(id,a));assert.ok(registry.authority(id,b))",
  "  await registry.disable(id,a);throw Error('Expected parent interruption')",
  "}else if(phase==='recover'){",
  "  assert.equal(registry.authority(id,a),null);assert.ok(registry.authority(id,b))",
  "  await assert.rejects(readFile(join(root,REVOCATION_FILE)),{code:'ENOENT'})",
  "  const again=await open();assert.equal(again.authority(id,a),null);assert.ok(again.authority(id,b))",
  "  const digest=registry.list()[0].digest;await registry.enable(id,a,origin,['panel.render'],digest)",
  "  assert.ok((await open()).authority(id,a));assert.ok((await open()).authority(id,b))",
  "}else throw Error('Unknown fixture phase')",
  "assert.ok(await readFile(join(root,REGISTRY_FILE)))",
  "process.send('done');process.disconnect()"
].join('\n')
const store=join(root,'src/shared/workspaceStore.ts').replaceAll('\\','/')
const plugin={name:'as3-revocation-fault',setup(build){
  build.onResolve({filter:/workspaceStore$/},args=>basename(args.importer)==='registry.ts'?{path:'registry-write',namespace:'as3-fault'}:undefined)
  build.onLoad({filter:/.*/,namespace:'as3-fault'},()=>({loader:'ts',resolveDir:root,contents:[
    'import {atomicWrite as actual} from '+JSON.stringify(store),
    "import {basename} from 'node:path'",
    "async function pause(){process.send('interruption-boundary');await new Promise(()=>setInterval(()=>{},1000))}",
    "export async function atomicWrite(...args:Parameters<typeof actual>){",
    "const phase=process.argv[2],registry=basename(args[0])==='extensions.registry.json'",
    "if(registry&&phase==='before')await pause()",
    "await actual(...args)",
    "if(registry&&phase==='after')await pause()",
    "}"
  ].join('\n')}))
}}
async function run(phase,profile,interrupt=false){
  const child=fork(bundle,[phase,profile,version],{stdio:['ignore','ignore','pipe','ipc'],windowsHide:true,execArgv:[]})
  let marker=false,completed=false,timedOut=false,stderr=0
  child.stderr.on('data',b=>{stderr+=b.length;if(stderr>65536)child.kill()})
  child.on('message',message=>{
    if(message==='interruption-boundary'&&interrupt&&!marker){marker=true;child.kill('SIGKILL')}
    else if(message==='done'&&!interrupt)completed=true
    else child.kill('SIGKILL')
  })
  const timer=setTimeout(()=>{timedOut=true;child.kill('SIGKILL')},20000)
  try{
    const {code,signal}=await new Promise((ok,reject)=>{child.once('error',reject);child.once('close',(code,signal)=>ok({code,signal}))})
    assert.ok(!timedOut&&stderr<=65536,'Fixture deadline or output limit')
    if(interrupt)assert.ok(marker&&(code!==0||signal!==null),'Did not interrupt at expected boundary')
    else assert.ok(completed&&code===0,'Fixture phase failed: '+phase)
  }finally{clearTimeout(timer)}
}
try{
  await esbuild.build({stdin:{contents:fixtureSource,resolveDir:root,sourcefile:'as3-revocation-fixture.ts',loader:'ts'},bundle:true,platform:'node',format:'esm',outfile:bundle,alias:{'@shared':join(root,'src/shared')},plugins:[plugin]})
  for(const boundary of ['before','after']){
    const profile=join(temp,boundary);await mkdir(profile)
    const registry=join(profile,'extensions.registry.json'),journal=join(profile,'extensions.revocations.json')
    await run('seed',profile)
    const previous=await readFile(registry)
    await run(boundary,profile,true)
    const current=await readFile(registry)
    assert.equal(previous.equals(current),boundary==='before')
    const wire=JSON.parse(await readFile(journal,'utf8'))
    assert.equal(wire.format,1)
    assert.deepEqual(JSON.parse(wire.payload),[{id:'example.synthetic',accountId:'a0b1c2d3-e4f5-4678-9abc-0123456789ab'}])
    await run('recover',profile)
    console.log('AS3 revocation process interruption '+boundary+' registry replacement PASS')
  }
  console.log('AS3 revocation restart: 2/2 interruption boundaries, neighbor and explicit re-consent PASS')
}finally{await rm(temp,{recursive:true,force:true,maxRetries:5,retryDelay:500})}
