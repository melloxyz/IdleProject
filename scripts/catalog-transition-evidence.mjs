import {expectedArtifacts} from './artifact-security-gate.mjs'
import {validateTransition} from './release-transition.mjs'
const methods=Object.freeze({'win-setup':'nsis-in-place-install','win-portable':'portable-side-by-side','linux-appimage':'appimage-extracted-replacement','mac-x64':'dmg-readonly-replacement','mac-arm64':'dmg-readonly-replacement'})
const checks=['account-identities','cookie-localstorage-persistence','closed-account-retained','graceful-shutdown']
const notRun=['removed-session-transition','revocation-transition']
const sha=(v,length)=>typeof v==='string'&&v.length===length&&/^[a-f0-9]+$/.test(v)
const exact=(actual,expected)=>Array.isArray(actual)&&actual.length===expected.length&&actual.every((v,i)=>v===expected[i])
export function transitionMethod(target){
 if(!Object.hasOwn(methods,target))throw Error('Unknown catalog transition target')
 return methods[target]
}
export function makeCatalogTransitionReport(identity,phases){
 const {target,version,commit,sha256,clean,method,previous}=identity
 if(!Object.hasOwn(methods,target)||!previous||!sha(commit,40)||!sha(previous.commit,40)||commit===previous.commit||typeof clean!=='boolean'||method!==transitionMethod(target)||!exact(phases,['seed','check']))throw Error('Invalid catalog transition identity')
 const current=expectedArtifacts(version)[target],old=expectedArtifacts(previous.version)[target]
 if(identity.name!==current.name||identity.platform!==current.platform||identity.arch!==current.arch||previous.name!==old.name)throw Error('Invalid catalog artifact target')
 validateTransition(previous,{version,sha256})
 return {schemaVersion:1,suite:'catalog-artifact-transition',target,...current,version,commit,sha256,clean,method,previous:{version:previous.version,commit:previous.commit,name:previous.name,sha256:previous.sha256},status:clean?'pass':'local-pass',phases:[...phases],checks:[...checks],notRun:[...notRun]}
}
export function verifyCatalogTransitionEvidence({version,sha:commit,reports,manifest,baseline}){
 const targets=Object.keys(expectedArtifacts(version))
 if(!Array.isArray(reports)||reports.length!==targets.length||!(manifest instanceof Map)||!(baseline?.manifest instanceof Map))throw Error('Incomplete catalog transition matrix')
 const seen=new Set()
 for(const report of reports){
  const expected=makeCatalogTransitionReport(report,report.phases)
  if(seen.has(report.target)||report.schemaVersion!==1||report.suite!==expected.suite||report.clean!==true||report.status!=='pass'||report.version!==version||report.commit!==commit||report.previous.version!==baseline.version||report.previous.commit!==baseline.sha||manifest.get(report.name)!==report.sha256||baseline.manifest.get(report.previous.name)!==report.previous.sha256||!exact(report.checks,checks)||!exact(report.notRun,notRun))throw Error('Invalid catalog transition report')
  seen.add(report.target)
 }
 return true
}
