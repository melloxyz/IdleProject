import {test} from 'node:test'
import assert from 'node:assert/strict'
import {expectedArtifacts} from './artifact-security-gate.mjs'
import {makeArtifactRuntimeReport,verifyArtifactRuntimeEvidence,runtimeMethod} from './artifact-runtime-evidence.mjs'
const version='0.4.34',commit='a'.repeat(40)
const targets=expectedArtifacts(version)
const privacy=t=>({schemaVersion:1,suite:'account-privacy-contracts',version,platform:t.platform,arch:t.arch,electronVersion:'45.6.0',packaged:true,durationMs:100,ok:true,provider:{available:true,legacyBackend:t.platform==='linux'?'basic_text':'not-applicable',assurance:t.platform==='linux'?'unverified':'platform-available'},checks:Array.from({length:16},(_,i)=>({id:'PRIV-'+String(i+1).padStart(2,'0'),status:'pass'}))})
const marker='AS3 PACKAGED INSPECTOR PASS: hostile flag and shortcut did not activate Inspector'
const identity=(target,i=0)=>({target,...targets[target],version,commit,clean:true,sha256:String(i+1).repeat(64),method:runtimeMethod(target)})
const output=t=>JSON.stringify(privacy(t))+'\n'+marker+'\n'
test('runtime reports require actual privacy aggregate and hostile Inspector marker, never infer upgrade/revocation',()=>{
  const id=identity('win-portable')
  const r=makeArtifactRuntimeReport(id,output(id))
  assert.equal(r.status,'pass')
  assert.equal(r.privacyChecks,16)
  assert.deepEqual(r.checks.map(c=>c.id),['launch','isolation','restart','remove-session','privacy','inspector-denied'])
  for(const bad of ['',JSON.stringify(privacy(id)),output(id)+marker,output(id).replace('"packaged":true','"packaged":false'),output(id).replace('"arch":"x64"','"arch":"arm64"')])assert.throws(()=>makeArtifactRuntimeReport(id,bad))
  assert.equal(makeArtifactRuntimeReport({...id,clean:false},output(id)).status,'local-pass')
  assert.throws(()=>makeArtifactRuntimeReport({...id,method:'unpacked'},output(id)))
})
test('runtime matrix binds every report to exact collected bytes and format-specific method',()=>{
 const reports=Object.keys(targets).map((target,i)=>{const id=identity(target,i);return makeArtifactRuntimeReport(id,output(id))})
 const manifest=new Map(reports.map(r=>[r.name,r.sha256]))
 const args={version,sha:commit,manifest,reports}
 assert.equal(verifyArtifactRuntimeEvidence(args),true)
 for(const patch of [{status:'local-pass'},{clean:false},{method:'unpacked'},{sha256:'f'.repeat(64)},{privacyChecks:15},{commit:'b'.repeat(40)},{checks:reports[0].checks.slice(1)},{checks:[...reports[0].checks,{id:'upgrade',status:'pass'}]}]){
  assert.throws(()=>verifyArtifactRuntimeEvidence({...args,reports:[{...reports[0],...patch},...reports.slice(1)]}))
 }
 assert.throws(()=>verifyArtifactRuntimeEvidence({...args,reports:reports.slice(1)}))
 assert.throws(()=>verifyArtifactRuntimeEvidence({...args,reports:[...reports.slice(1),reports[1]]}))
})
