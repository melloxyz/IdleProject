import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {runtimeMethod} from './artifact-runtime-evidence.mjs'
import {makeCatalogTransitionReport,transitionMethod} from './catalog-transition-evidence.mjs'
import {consolidateArtifactEvidence, expectedArtifacts, verifyArtifactEvidence, verifySourceEvidence} from './artifact-security-gate.mjs'

const version='0.4.34', sha='a'.repeat(40)
const checks=['launch','isolation','restart','remove-session','privacy','inspector-denied','upgrade','removed-session-transition','revocation-retained']
const targets=['win-setup','win-portable','linux-appimage','mac-x64','mac-arm64']
const names=['IdleProject-0.4.34-setup-x64.exe','IdleProject-0.4.34-portable-x64.exe','IdleProject-0.4.34-linux-x86_64.AppImage','IdleProject-0.4.34-mac-x64.dmg','IdleProject-0.4.34-mac-arm64.dmg']
const hashes=names.map(n=>createHash('sha256').update(n).digest('hex'))
const manifest=new Map(names.map((n,i)=>[n,hashes[i]]))
const priorVersion='0.4.33',priorSha='b'.repeat(40)
const priorNames=names.map(n=>n.replace(version,priorVersion))
const priorHashes=priorNames.map(n=>createHash('sha256').update(n).digest('hex'))
const baseline={version:priorVersion,sha:priorSha,manifest:new Map(priorNames.map((n,i)=>[n,priorHashes[i]]))}
// Synthetic controls. These fixtures are never used by native report producers.
const storageSteps=['ordinary-launch','seed-A','seed-B','seed-C','delete-A-acknowledged','empty-C','check-B','graceful-shutdown','baseline-graceful-shutdown','candidate-retired-identity-absent','after-empty-C','after-check-B','candidate-graceful-shutdown','partition-copy-exact','audit-empty-A','audit-check-B','audit-empty-C','original-partitions-unchanged','candidate-empty-A']
const winSteps=['disposable-ca-installed','ordinary-launch','closed-accounts-created','https-old-A','https-old-B','package-file-selected','installed-without-consent','A-consent-persisted','independent-A-B-consents','old-live-A-B-positive','old-A-revoked-B-retained','old-live-A-denied-B-positive','old-live-accounts-closed','graceful-shutdown','baseline-graceful-shutdown','https-next-A','https-next-B','candidate-A-disabled-B-enabled','candidate-live-A-denied-B-positive','candidate-cancel-no-consent','candidate-explicit-A-reconsent','candidate-live-A-B-positive','candidate-explicit-quit-active','candidate-graceful-shutdown']
const unixSteps=['isolated-tls-chain-and-nss','https-fixture-ready','ordinary-launch','old-A-secure-cookie','old-B-secure-cookie','package-file-selected','installed-without-consent','A-consent-persisted','independent-A-B-consents','old-live-B-positive','old-live-A-positive','old-A-revoked','old-B-retained','old-live-accounts-closed','baseline-graceful-shutdown','candidate-retained-registry','next-A-secure-cookie','next-B-secure-cookie','candidate-live-A-denied-B-positive','candidate-cancel-retains-revocation','candidate-explicit-reconsent-both-positive','candidate-graceful-shutdown','isolated-ca-removed']
const reports=()=>targets.map((target,i)=>{
  const identity={schemaVersion:1,clean:true,status:'pass',target,version,commit:sha,name:names[i],sha256:hashes[i],platform:i<2?'win32':i===2?'linux':'darwin',arch:i===4?'arm64':'x64'}
  const upgradeFrom={version:priorVersion,commit:priorSha,name:priorNames[i],sha256:priorHashes[i]}
  const native={schemaVersion:1,status:'pass',target,platform:identity.platform,arch:identity.arch,method:runtimeMethod(target),
    baselineVersion:priorVersion,baselineCommit:priorSha,baselineSha256:priorHashes[i],candidateCommit:sha,candidateVersion:version,candidateSha256:hashes[i],
    probeSourceCommit:sha,stage:'complete',cleanupFailed:false,primaryFailureStage:null}
  return {...identity,suite:'artifact-security',upgradeFrom,checks:checks.map(id=>({id,status:'pass'})),
    runtime:{...identity,suite:'artifact-runtime',method:runtimeMethod(target),privacyChecks:16,electronVersion:'45.6.0',providerAssurance:i===2?'unverified':'platform-available',checks:checks.slice(0,6).map(id=>({id,status:'pass'}))},
    catalog:makeCatalogTransitionReport({...identity,previous:upgradeFrom,method:transitionMethod(target)},['seed','check']),
    storage:{...native,suite:'historical-storage-transition',readerElectron:'45.6.0',completed:[...storageSteps]},
    revocation:{...native,suite:'historical-mod-transition',tlsTrustRemoved:true,installedDigest:'d'.repeat(64),completed:[...(i<2?winSteps:i===2?unixSteps:['isolated-tls-chain-and-keychain',...unixSteps.slice(1)])]}}
})
test('exact distribution targets and complete evidence pass',()=>{
  assert.deepEqual(Object.values(expectedArtifacts(version)).map(x=>x.name),names)
  assert.equal(verifyArtifactEvidence({version,sha,manifest,baseline,reports:reports()}),true)
})
test('reject missing duplicate unexpected and failed evidence',()=>{
  for(const r of [reports().slice(1),[...reports(),reports()[0]],reports().map((r,i)=>i===0?{...r,target:'unknown'}:r),reports().map((r,i)=>i===0?{...r,checks:r.checks.map((c,j)=>j===0?{...c,status:'not-run'}:c)}:r)])assert.throws(()=>verifyArtifactEvidence({version,sha,manifest,baseline,reports:r}))
})
test('reject stale commit, mismatched bytes, architecture and malformed check sets',()=>{
  for(const patch of [{commit:'b'.repeat(40)},{sha256:'f'.repeat(64)},{arch:'arm64'},{name:names[1]},{version:'0.4.33'},{checks:checks.slice(1).map(id=>({id,status:'pass'}))},{checks:checks.map(()=>({id:checks[0],status:'pass'}))}]){
    const r=reports();r[0]={...r[0],...patch};assert.throws(()=>verifyArtifactEvidence({version,sha,manifest,baseline,reports:r}))
  }
  assert.throws(()=>verifyArtifactEvidence({version,sha,manifest:new Map(),baseline,reports:reports()}))
})
test('source aggregate requires exact successful Windows and Linux executions',()=>{
  const r=['win32','linux'].map(platform=>({schemaVersion:1,suite:'source-security',platform,arch:'x64',commit:sha,version,status:'pass',clean:true,privacyChecks:16,revocationBoundaries:2}))
  assert.equal(verifySourceEvidence({version,sha,reports:r}),true)
  for(const bad of [r.slice(1),[r[0],r[0]],[r[0],{...r[1],status:'skipped'}],[r[0],{...r[1],commit:'b'.repeat(40)}]])assert.throws(()=>verifySourceEvidence({version,sha,reports:bad}))
})

test('source aggregate cannot promote dirty or partial native reports',()=>{
  const r=['win32','linux'].map(platform=>({schemaVersion:1,suite:'source-security',platform,arch:'x64',commit:sha,version,status:'pass',clean:true,privacyChecks:16,revocationBoundaries:2}))
  assert.equal(verifySourceEvidence({version,sha,reports:r}),true)
  for(const patch of [{clean:false},{privacyChecks:15},{revocationBoundaries:1},{status:'local-pass'},{clean:undefined}])assert.throws(()=>verifySourceEvidence({version,sha,reports:[r[0],{...r[1],...patch}]}))
})

test('distribution gate binds each upgrade to the exact attested previous inventory and rejects same-version restart',()=>{
  const previousVersion='0.4.33',previousSha='b'.repeat(40)
  const previousNames=names.map(n=>n.replace(version,previousVersion))
  const previousHashes=previousNames.map(n=>createHash('sha256').update(n).digest('hex'))
  const previousManifest=new Map(previousNames.map((n,i)=>[n,previousHashes[i]]))
  const baseline={version:previousVersion,sha:previousSha,manifest:previousManifest}
  const r=reports().map((report,i)=>({...report,upgradeFrom:{version:previousVersion,commit:previousSha,name:previousNames[i],sha256:previousHashes[i]}}))
  const args={version,sha,manifest,reports:r,baseline}
  assert.equal(verifyArtifactEvidence(args),true)
  for(const patch of [{version},{commit:sha},{name:previousNames[1]},{sha256:'f'.repeat(64)}])assert.throws(()=>verifyArtifactEvidence({...args,reports:r.map((report,i)=>i===0?{...report,upgradeFrom:{...report.upgradeFrom,...patch}}:report)}))
  assert.throws(()=>verifyArtifactEvidence({...args,baseline:undefined}))
  assert.throws(()=>verifyArtifactEvidence({...args,baseline:{...baseline,manifest:new Map()}}))
  assert.throws(()=>verifyArtifactEvidence({...args,reports:r.map((report,i)=>i===0?{...report,upgradeFrom:undefined}:report)}))
})

test('publication requires App Security / Electron on the exact successful main CI run',async()=>{
  const {requiredMainChecks,verifyJobs}=await import('./release-gate.mjs')
  assert.ok(requiredMainChecks['ci.yml'].includes('App Security / Electron'))
  const jobs=requiredMainChecks['ci.yml'].map(name=>({name,status:'completed',conclusion:'success'}))
  assert.doesNotThrow(()=>verifyJobs('ci.yml',requiredMainChecks['ci.yml'],jobs))
  assert.throws(()=>verifyJobs('ci.yml',requiredMainChecks['ci.yml'],jobs.filter(j=>j.name!=='App Security / Electron')))
  assert.throws(()=>verifyJobs('ci.yml',requiredMainChecks['ci.yml'],jobs.map(j=>j.name==='App Security / Electron'?{...j,conclusion:'skipped'}:j)))
})

test('full distribution gate rejects local-only evidence and same-version removal substituted for transition removal',()=>{
 const args={version,sha,manifest,baseline,reports:reports()}
 for(const patch of [{clean:false},{clean:undefined},{status:'local-pass'},{status:undefined},{checks:checks.filter(id=>id!=='removed-session-transition').map(id=>({id,status:'pass'}))}])assert.throws(()=>verifyArtifactEvidence({...args,reports:[{...args.reports[0],...patch},...args.reports.slice(1)]}))
})

test('distribution rejects unsupported pass labels, mismatched nested reports and partial native proof',()=>{
  const reject=mutate=>{
    const matrix=reports()
    mutate(matrix[2],matrix)
    assert.throws(()=>verifyArtifactEvidence({version,sha,manifest,baseline,reports:matrix}))
  }
  for(const key of ['runtime','catalog','storage','revocation']){
    reject(r=>delete r[key])
    reject((r,matrix)=>{r[key]=matrix[0][key]})
    reject(r=>{r[key].status='failed'})
  }
  for(const key of ['storage','revocation']){
    for(const patch of [{probeSourceCommit:priorSha},{baselineCommit:sha},{baselineSha256:hashes[2]},{candidateSha256:hashes[0]},
      {cleanupFailed:true},{primaryFailureStage:'failed'},{stage:'partial'},{notRun:['full-artifact-gate']},{suite:'historical-linux-storage-feasibility'}]){
      reject(r=>Object.assign(r[key],patch))
    }
    reject(r=>{r[key].completed[0]=r[key].completed[1]})
  }
  reject(r=>{r.storage.completed=r.storage.completed.filter(step=>step!=='candidate-empty-A')})
  reject(r=>{r.storage.completed=r.storage.completed.filter(step=>step!=='audit-empty-A')})
  reject(r=>{r.storage.readerElectron='44.0.0'})
  reject(r=>{r.revocation.tlsTrustRemoved=false})
  reject(r=>{r.revocation.completed=r.revocation.completed.filter(step=>step!=='candidate-cancel-retains-revocation')})
  reject(r=>{r.runtime.privacyChecks=15})
  reject(r=>{r.catalog.previous.sha256=hashes[3]})
  reject(r=>{r.notRun=['revocation-retained']})
  reject(r=>{r.checks[8].cleanupFailed=true})
  reject(r=>{r.runtime.checks[0].notRun=true})
  reject(r=>{r.catalog.cleanupFailed=true})
  reject(r=>{r.upgradeFrom.notRun=['candidate-empty-A']})
  reject(r=>{r.primaryFailureStage='before-cleanup'})
})

test('consolidation preserves native reports and cannot promote pilot or stale evidence',()=>{
  const matrix=reports()
  const bundles=matrix.map(({runtime,catalog,storage,revocation})=>({runtime,catalog,storage,revocation}))
  const collect=()=>consolidateArtifactEvidence({version,sha,manifest,baseline,bundles})
  assert.deepEqual(collect(),matrix)
  bundles[1].storage.suite='historical-native-deleted-partition-independent-diagnostic'
  assert.throws(collect)
  bundles[1].storage=reports()[1].storage
  bundles[1].revocation.probeSourceCommit=priorSha
  assert.throws(collect)
})
