import {parseVersion,compareVersions,releaseChannel} from './release-policy.mjs'

const requiredChecks=Object.freeze(['launch','isolation','restart','remove-session','privacy','inspector-denied','upgrade','removed-session-transition','revocation-retained'])
const requireIdentity=(version,sha)=>{
  parseVersion(version)
  if(typeof sha!=='string'||sha.length!==40||!(/^[a-f0-9]{40}$/).test(sha))throw Error('Expected exact source commit')
}
export function expectedArtifacts(version){
  parseVersion(version)
  const prefix='IdleProject-'+version
  return {
    'win-setup':{name:prefix+'-setup-x64.exe',platform:'win32',arch:'x64'},
    'win-portable':{name:prefix+'-portable-x64.exe',platform:'win32',arch:'x64'},
    'linux-appimage':{name:prefix+'-linux-x86_64.AppImage',platform:'linux',arch:'x64'},
    'mac-x64':{name:prefix+'-mac-x64.dmg',platform:'darwin',arch:'x64'},
    'mac-arm64':{name:prefix+'-mac-arm64.dmg',platform:'darwin',arch:'arm64'}
  }
}
function exactReports(reports,keys,key,validate){
  if(!Array.isArray(reports)||reports.length!==keys.length)throw Error('Incomplete security evidence matrix')
  const seen=new Set()
  for(const report of reports){
    const id=report?.[key]
    if(!keys.includes(id)||seen.has(id)||!validate(report,id))throw Error('Invalid or unsuccessful security evidence')
    seen.add(id)
  }
  return true
}
function matches(r,suite,version,sha){
  return r.schemaVersion===1&&r.suite===suite&&r.version===version&&r.commit===sha
}
function completeChecks(checks){
  return exactReports(checks,requiredChecks,'id',c=>c.status==='pass')
}
export function verifyArtifactEvidence({version,sha,manifest,reports,baseline}){
  requireIdentity(version,sha)
  if(!(manifest instanceof Map)||!(baseline?.manifest instanceof Map))throw Error('Expected both verified checksum inventories')
  requireIdentity(baseline.version,baseline.sha)
  if(releaseChannel(baseline.version)!=='stable'||compareVersions(version,baseline.version)<=0||baseline.sha===sha)throw Error('Expected distinct earlier stable source release')
  const targets=expectedArtifacts(version),previous=expectedArtifacts(baseline.version)
  return exactReports(reports,Object.keys(targets),'target',(r,id)=>{
    const t=targets[id],hash=manifest.get(t.name),old=previous[id],oldHash=baseline.manifest.get(old.name),transition=r.upgradeFrom
    return matches(r,'artifact-security',version,sha)&&r.clean===true&&r.status==='pass'&&r.name===t.name&&r.platform===t.platform&&r.arch===t.arch&&
      typeof hash==='string'&&hash.length===64&&/^[a-f0-9]{64}$/.test(hash)&&r.sha256===hash&&completeChecks(r.checks)&&typeof oldHash==='string'&&oldHash.length===64&&/^[a-f0-9]{64}$/.test(oldHash)&&oldHash!==hash&&transition?.version===baseline.version&&transition.commit===baseline.sha&&transition.name===old.name&&transition.sha256===oldHash
  })
}
export function verifySourceEvidence({version,sha,reports}){
  requireIdentity(version,sha)
  return exactReports(reports,['win32','linux'],'platform',r=>matches(r,'source-security',version,sha)&&r.arch==='x64'&&r.status==='pass'&&r.clean===true&&r.privacyChecks===16&&r.revocationBoundaries===2)
}
