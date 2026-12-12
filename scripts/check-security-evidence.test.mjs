import {test} from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync,spawnSync} from 'node:child_process'
import {readFile,mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
test('source CLI enforces complete separate inventories and clean exact reports',async()=>{
  // Parser integration controls only, never uploaded as native runtime evidence.
  const root=await mkdtemp(join(tmpdir(),'ip-as4-cli-test-'))
  const sha=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim()
  const version=JSON.parse(await readFile(new URL('../package.json',import.meta.url),'utf8')).version
  const run=()=>spawnSync(process.execPath,[resolve('scripts/check-security-evidence.mjs'),'source',root],{encoding:'utf8',timeout:10000,windowsHide:true})
  const report=platform=>({schemaVersion:1,suite:'source-security',platform,arch:'x64',commit:sha,version,status:'pass',clean:true,privacyChecks:16,revocationBoundaries:2})
  const win=join(root,'source-security-Windows'),linux=join(root,'source-security-Linux')
  try{
    await mkdir(win);await writeFile(join(win,'source-security.json'),JSON.stringify(report('win32')))
    assert.equal(run().status,1)
    await mkdir(linux)
    const file=join(linux,'source-security.json')
    await writeFile(file,JSON.stringify(report('linux')))
    assert.equal(run().status,0)
    await writeFile(file,JSON.stringify({...report('linux'),clean:false,status:'local-pass'}))
    assert.equal(run().status,1)
    await writeFile(file,JSON.stringify({...report('linux'),commit:sha==='a'.repeat(40)?'b'.repeat(40):'a'.repeat(40)}))
    assert.equal(run().status,1)
    await writeFile(file,JSON.stringify(report('linux')))
    await writeFile(join(linux,'unexpected.json'),'{}')
    assert.equal(run().status,1)
  }finally{await rm(root,{recursive:true,force:true})}
})

test('runtime CLI rejects missing, modified and local-only packaged reports',async()=>{
  // Synthetic integration controls, not genuine native evidence.
  const {expectedArtifacts}=await import('./artifact-security-gate.mjs')
  const {runtimeMethod}=await import('./artifact-runtime-evidence.mjs')
  const root=await mkdtemp(join(tmpdir(),'ip-as4-runtime-cli-'))
  const sha=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim()
  const version=JSON.parse(await readFile(new URL('../package.json',import.meta.url),'utf8')).version
  const dir=join(root,'runtime-evidence'),manifest=join(root,'SHA256SUMS.txt')
  const reports=Object.entries(expectedArtifacts(version)).map(([target,spec],i)=>({schemaVersion:1,suite:'artifact-runtime',target,...spec,version,commit:sha,sha256:String(i+1).repeat(64),method:runtimeMethod(target),clean:true,status:'pass',privacyChecks:16,checks:['launch','isolation','restart','remove-session','privacy','inspector-denied'].map(id=>({id,status:'pass'}))}))
  const run=()=>spawnSync(process.execPath,[resolve('scripts/check-security-evidence.mjs'),'runtime',dir,manifest],{encoding:'utf8',timeout:10000,windowsHide:true})
  const folder=r=>join(dir,'artifact-runtime-'+r.target)
  const file=r=>join(folder(r),'artifact-runtime.json')
  try{
    await mkdir(dir)
    await writeFile(manifest,reports.map(r=>r.sha256+'  '+r.name).join('\n')+'\n')
    for(const r of reports.slice(0,-1)){await mkdir(folder(r));await writeFile(file(r),JSON.stringify(r))}
    assert.equal(run().status,1)
    const last=reports.at(-1)
    await mkdir(folder(last));await writeFile(file(last),JSON.stringify(last))
    assert.equal(run().status,0)
    for(const patch of [{sha256:'f'.repeat(64)},{clean:false,status:'local-pass'},{method:'unpacked'}]){
      await writeFile(file(last),JSON.stringify({...last,...patch}));assert.equal(run().status,1)
    }
    await writeFile(file(last),JSON.stringify(last));await writeFile(join(folder(last),'unexpected.json'),'{}')
    assert.equal(run().status,1)
  }finally{await rm(root,{recursive:true,force:true})}
})
