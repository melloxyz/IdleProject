import {test} from 'node:test'
import assert from 'node:assert/strict'
import {expectedArtifacts} from './artifact-security-gate.mjs'
import {makeCatalogTransitionReport,verifyCatalogTransitionEvidence,transitionMethod} from './catalog-transition-evidence.mjs'
const version='0.4.35',sha='a'.repeat(40),oldVersion='0.4.34',oldSha='b'.repeat(40)
const targets=expectedArtifacts(version),old=expectedArtifacts(oldVersion)
const reports=()=>Object.keys(targets).map((target,i)=>makeCatalogTransitionReport({
 target,...targets[target],version,commit:sha,clean:true,sha256:String(i+1).repeat(64),method:transitionMethod(target),
 previous:{version:oldVersion,commit:oldSha,name:old[target].name,sha256:(i+6).toString(16).repeat(64)}
},['seed','check']))
const args=()=>{const r=reports();return {version,sha,reports:r,manifest:new Map(r.map(x=>[x.name,x.sha256])),baseline:{version:oldVersion,sha:oldSha,manifest:new Map(r.map(x=>[x.previous.name,x.previous.sha256]))}}}
test('requires real ordered phases and distinguishes catalog persistence from deletion and revocation',()=>{
 const r=reports()[0];assert.equal(r.suite,'catalog-artifact-transition');assert.equal(r.status,'pass')
 assert.deepEqual(r.notRun,['removed-session-transition','revocation-transition'])
 for(const phases of [[],['seed'],['check','seed'],['seed','check','check']])assert.throws(()=>makeCatalogTransitionReport(r,phases))
 assert.throws(()=>makeCatalogTransitionReport({...r,method:'unpacked'},['seed','check']))
 assert.throws(()=>makeCatalogTransitionReport({...r,previous:{...r.previous,version:r.version}},['seed','check']))
})
test('complete catalog matrix must match exact attested baseline and current inventory',()=>{
 const a=args();assert.equal(verifyCatalogTransitionEvidence(a),true)
 for(const patch of [{clean:false,status:'local-pass'},{sha256:'f'.repeat(64)},{method:'unpacked'},{previous:{...a.reports[0].previous,sha256:'f'.repeat(64)}},{notRun:[]},{phases:['seed','seed']}])assert.throws(()=>verifyCatalogTransitionEvidence({...a,reports:[{...a.reports[0],...patch},...a.reports.slice(1)]}))
 assert.throws(()=>verifyCatalogTransitionEvidence({...a,reports:a.reports.slice(1)}))
 assert.throws(()=>verifyCatalogTransitionEvidence({...a,reports:[a.reports[0],...a.reports.slice(0,-1)]}))
})
