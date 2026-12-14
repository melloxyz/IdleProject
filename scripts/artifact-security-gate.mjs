import {isDeepStrictEqual} from 'node:util'
import {verifyArtifactRuntimeEvidence} from './artifact-runtime-evidence.mjs'
import {makeCatalogTransitionReport,verifyCatalogTransitionEvidence} from './catalog-transition-evidence.mjs'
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
// The stock reader examines a copy after shutdown. It cannot attest to the live candidate's view of A.
const storageSteps=[
  'ordinary-launch','seed-A','seed-B','seed-C','delete-A-acknowledged','empty-C','check-B','graceful-shutdown',
  'baseline-graceful-shutdown','candidate-retired-identity-absent','after-empty-C','after-check-B',
  'candidate-graceful-shutdown','partition-copy-exact','audit-empty-A','audit-check-B','audit-empty-C','original-partitions-unchanged','candidate-empty-A'
]
const consentSteps=['package-file-selected','installed-without-consent','A-consent-persisted','independent-A-B-consents']
const windowsModSteps=[
  'disposable-ca-installed','ordinary-launch','closed-accounts-created','https-old-A','https-old-B',...consentSteps,
  'old-live-A-B-positive','old-A-revoked-B-retained','old-live-A-denied-B-positive','old-live-accounts-closed',
  'graceful-shutdown','baseline-graceful-shutdown','https-next-A','https-next-B','candidate-A-disabled-B-enabled',
  'candidate-live-A-denied-B-positive','candidate-cancel-no-consent','candidate-explicit-A-reconsent','candidate-live-A-B-positive',
  'candidate-explicit-quit-active','candidate-graceful-shutdown'
]
const linuxModSteps=[
  'isolated-tls-chain-and-nss','https-fixture-ready','ordinary-launch','old-A-secure-cookie','old-B-secure-cookie',
  ...consentSteps,'old-live-B-positive','old-live-A-positive','old-A-revoked','old-B-retained','old-live-accounts-closed',
  'baseline-graceful-shutdown','candidate-retained-registry','next-A-secure-cookie','next-B-secure-cookie',
  'candidate-live-A-denied-B-positive','candidate-cancel-retains-revocation','candidate-explicit-reconsent-both-positive',
  'candidate-graceful-shutdown','isolated-ca-removed'
]
function nativeProof(r){
  const {target,platform,arch,runtime,catalog,storage,revocation,upgradeFrom}=r
  const identity={
    schemaVersion:1,target,platform,arch,method:runtime.method,status:'pass',stage:'complete',cleanupFailed:false,primaryFailureStage:null,
    baselineVersion:upgradeFrom.version,baselineCommit:upgradeFrom.commit,baselineSha256:upgradeFrom.sha256,
    candidateVersion:r.version,candidateCommit:r.commit,candidateSha256:r.sha256,probeSourceCommit:r.commit
  }
  const modSteps=platform==='win32'?windowsModSteps:platform==='linux'?linuxModSteps:['isolated-tls-chain-and-keychain',...linuxModSteps.slice(1)]
  return runtime.target===target&&catalog.target===target&&isDeepStrictEqual(catalog.previous,upgradeFrom)&&
    typeof runtime.electronVersion==='string'&&/^\d+\.\d+\.\d+$/.test(runtime.electronVersion)&&
    isDeepStrictEqual(storage,{...identity,suite:'historical-storage-transition',readerElectron:runtime.electronVersion,completed:storageSteps})&&
    typeof revocation?.installedDigest==='string'&&/^[a-f0-9]{64}$/.test(revocation.installedDigest)&&
    isDeepStrictEqual(revocation,{...identity,suite:'historical-mod-transition',installedDigest:revocation.installedDigest,tlsTrustRemoved:true,completed:modSteps})
}
export function consolidateArtifactEvidence({version,sha,manifest,baseline,bundles}){
  requireIdentity(version,sha)
  if(!(manifest instanceof Map)||!(baseline?.manifest instanceof Map))throw Error('Expected both verified checksum inventories')
  requireIdentity(baseline.version,baseline.sha)
  if(releaseChannel(baseline.version)!=='stable'||compareVersions(version,baseline.version)<=0||baseline.sha===sha)throw Error('Expected distinct earlier stable source release')
  if(!Array.isArray(bundles))throw Error('Missing distribution reports')
  verifyArtifactRuntimeEvidence({version,sha,manifest,reports:bundles.map(b=>b.runtime)})
  verifyCatalogTransitionEvidence({version,sha,manifest,baseline,reports:bundles.map(b=>b.catalog)})
  return bundles.map(({runtime,catalog,storage,revocation})=>{
    const {target,platform,arch,name,sha256,method,electronVersion,providerAssurance}=runtime
    const identity={schemaVersion:1,target,platform,arch,name,sha256,version,commit:sha,clean:true,status:'pass'}
    const old=expectedArtifacts(baseline.version)[target]
    const upgradeFrom={version:baseline.version,commit:baseline.sha,name:old.name,sha256:baseline.manifest.get(old.name)}
    const report={...identity,suite:'artifact-security',upgradeFrom,runtime,catalog,storage,revocation}
    const checks=requiredChecks.map(id=>({id,status:'pass'}))
    if(!isDeepStrictEqual(runtime,{...identity,suite:'artifact-runtime',method,electronVersion,providerAssurance,privacyChecks:16,checks:checks.slice(0,6)})||
       !isDeepStrictEqual(catalog,makeCatalogTransitionReport(catalog,catalog.phases))||!nativeProof(report)){
      throw Error('Incomplete or inconsistent distribution proof')
    }
    return {...report,checks}
  })
}
export function verifyArtifactEvidence({version,sha,manifest,reports,baseline}){
  const validated=consolidateArtifactEvidence({version,sha,manifest,baseline,bundles:reports})
  if(!isDeepStrictEqual(reports,validated))throw Error('Invalid distribution evidence summary')
  return true
}
export function verifySourceEvidence({version,sha,reports}){
  requireIdentity(version,sha)
  return exactReports(reports,['win32','linux'],'platform',r=>matches(r,'source-security',version,sha)&&r.arch==='x64'&&r.status==='pass'&&r.clean===true&&r.privacyChecks===16&&r.revocationBoundaries===2)
}
