// Validate actual child-process evidence. Never infer a pass from exit code alone.
import {parseVersion} from './release-policy.mjs'
import {uiFailureCategories} from './privacy-output.mjs'
const ids=Array.from({length:16},(_,i)=>'PRIV-'+String(i+1).padStart(2,'0'))
const revocationLines=['AS3 revocation process interruption before registry replacement PASS','AS3 revocation process interruption after registry replacement PASS','AS3 revocation restart: 2/2 interruption boundaries, neighbor and explicit re-consent PASS']
const fail=()=>{throw Error('Incomplete or mismatched native security evidence')}
export function parsePrivacyEvidence(output,identity,packaged){
  const reports=[]
  for(const line of output.split(/\r?\n/)){
    if(!line.startsWith('{'))continue
    let r
    try{r=JSON.parse(line)}catch{continue}
    if(r?.suite==='account-privacy-contracts')reports.push(r)
  }
  if(reports.length!==1)fail()
  const r=reports[0],p=r.provider
  const backend=identity.platform==='linux'?['basic_text','gnome_libsecret','kwallet','kwallet5','kwallet6','unknown']:['not-applicable']
  if(r.schemaVersion!==1||r.ok!==true||r.packaged!==packaged||r.version!==identity.version||r.platform!==identity.platform||r.arch!==identity.arch||
    typeof r.electronVersion!=='string'||!/^\d+\.\d+\.\d+$/.test(r.electronVersion)||!Number.isFinite(r.durationMs)||r.durationMs<0||
    typeof p?.available!=='boolean'||!backend.includes(p.legacyBackend)||p.assurance!==(!p.available?'unavailable':identity.platform==='linux'?'unverified':'platform-available')||
    !Array.isArray(r.checks)||r.checks.length!==ids.length||r.checks.some((c,i)=>c?.id!==ids[i]||c.status!=='pass'))fail()
  return {privacyChecks:ids.length,electronVersion:r.electronVersion,providerAssurance:p.assurance}
}
export function parseRevocationEvidence(output){
  const lines=output.split(/\r?\n/)
  if(revocationLines.some(l=>lines.filter(x=>x===l).length!==1))fail()
  return {revocationBoundaries:2}
}
export function makeSourceReport(identity,privacy,revocation){
  parseVersion(identity.version)
  if(typeof identity.commit!=='string'||!/^[a-f0-9]{40}$/.test(identity.commit)||identity.commit.length!==40||
    !['win32','linux'].includes(identity.platform)||identity.arch!=='x64'||typeof identity.clean!=='boolean'||
    privacy?.privacyChecks!==16||revocation?.revocationBoundaries!==2)fail()
  return {schemaVersion:1,suite:'source-security',version:identity.version,commit:identity.commit,platform:identity.platform,arch:identity.arch,clean:identity.clean,status:identity.clean?'pass':'local-pass',privacyChecks:privacy.privacyChecks,revocationBoundaries:revocation.revocationBoundaries,electronVersion:privacy.electronVersion,providerAssurance:privacy.providerAssurance}
}

// Only fixed labels from the inner runner may leave the output boundary.
export function classifySecurityFailure(output){
  const text=String(output)
  const phases=['upgrade','persistence','load','shell','performance','catalog-restart','privacy-restart','privacy','ui','core-security','extension-registry','extension-isolation','capability-broker','pokeidle-hud','isolation']
  const stageLine=text.split(/\r?\n/).find(l=>l.startsWith('Error: Electron smoke exit: 1; isolation; stage='))
  if(stageLine){
    const match=/^Error: Electron smoke exit: 1; isolation; stage=([a-z-]+)(?:; check=([a-z-]+))?$/.exec(stageLine)
    if(match&&phases.includes(match[1]))return 'isolation:'+match[1]+(match[1]==='ui'&&uiFailureCategories.includes(match[2])?':'+match[2]:'')
  }
  for(const label of ['privacy-profile','privacy-assertion','isolation'])if(text.includes('Error: Electron smoke exit: 1; '+label))return label
  for(const phase of ['seed','interrupt','check'])if(text.includes('Error: Recovery phase '+phase+' failed (exit '))return 'privacy-restart:'+phase
  if(text.includes('Error: Electron smoke exceeded aggregate deadline'))return 'isolation-timeout'
  if(text.includes('Error: Synthetic credential in process output')||text.includes('Error: Synthetic Mod-private marker in process output')||text.includes('Error: Unsafe recovery output'))return 'output-scan'
  return 'unclassified'
}
