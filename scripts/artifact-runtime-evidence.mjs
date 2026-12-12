// Same-version exact packaged runtime evidence, deliberately distinct from upgrade evidence.
import {expectedArtifacts} from './artifact-security-gate.mjs'
import {parsePrivacyEvidence} from './source-security-evidence.mjs'
const methods=Object.freeze({'win-setup':'nsis-installed','win-portable':'portable-launcher','linux-appimage':'appimage-extracted','mac-x64':'dmg-readonly-mounted','mac-arm64':'dmg-readonly-mounted'})
const checks=Object.freeze(['launch','isolation','restart','remove-session','privacy','inspector-denied'])
const marker='AS3 PACKAGED INSPECTOR PASS: hostile flag and shortcut did not activate Inspector'
const hex=(v,len)=>typeof v==='string'&&v.length===len&&/^[a-f0-9]+$/.test(v)
export function runtimeMethod(target){
  if(!Object.hasOwn(methods,target))throw Error('Unknown runtime target')
  return methods[target]
}
function validateIdentity(r){
  const target=expectedArtifacts(r.version)[r.target]
  if(!Object.hasOwn(methods,r.target)||!target||r.name!==target.name||r.platform!==target.platform||r.arch!==target.arch||r.method!==runtimeMethod(r.target)||!hex(r.sha256,64)||!hex(r.commit,40)||typeof r.clean!=='boolean')throw Error('Invalid runtime artifact identity')
}
export function makeArtifactRuntimeReport(identity,output){
  validateIdentity(identity)
  const privacy=parsePrivacyEvidence(output,identity,true)
  if(output.split(/\r?\n/).filter(line=>line===marker).length!==1)throw Error('Missing or duplicated hostile Inspector proof')
  return {schemaVersion:1,suite:'artifact-runtime',target:identity.target,name:identity.name,version:identity.version,commit:identity.commit,sha256:identity.sha256,platform:identity.platform,arch:identity.arch,method:identity.method,clean:identity.clean,status:identity.clean?'pass':'local-pass',...privacy,checks:checks.map(id=>({id,status:'pass'}))}
}
export function verifyArtifactRuntimeEvidence({version,sha,manifest,reports}){
  const expected=expectedArtifacts(version)
  if(!hex(sha,40)||!(manifest instanceof Map)||!Array.isArray(reports)||reports.length!==Object.keys(expected).length)throw Error('Incomplete packaged runtime matrix')
  const seen=new Set()
  for(const r of reports){
    validateIdentity(r)
    if(seen.has(r.target)||r.schemaVersion!==1||r.suite!=='artifact-runtime'||r.version!==version||r.commit!==sha||r.clean!==true||r.status!=='pass'||manifest.get(r.name)!==r.sha256||r.privacyChecks!==16||
      !Array.isArray(r.checks)||r.checks.length!==checks.length||r.checks.some((c,i)=>c?.id!==checks[i]||c.status!=='pass'))throw Error('Invalid or unsuccessful packaged runtime evidence')
    seen.add(r.target)
  }
  return true
}
