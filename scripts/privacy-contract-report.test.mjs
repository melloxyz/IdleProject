import assert from 'node:assert/strict'
import {test} from 'node:test'
import {privacyContractReport} from './privacy-contract-report.mjs'
const complete={fixtureVerified:true,outputScanVerified:true,persistenceVerified:true,importVerified:true,shutdownVerified:true,catalogRestartVerified:true,privacyRestartVerified:true,provider:{available:true,legacyBackend:'not-applicable',assurance:'platform-available'},platform:'win32',arch:'x64',version:'0.4.32',electronVersion:'45.6.0',packaged:false,durationMs:1000}
test('source contract report requires independent runtime evidence for every group',()=>{
  const r=privacyContractReport(complete)
  assert.equal(r.ok,true);assert.equal(r.checks.length,16)
  assert.deepEqual(r.checks.map(c=>c.id),Array.from({length:16},(_,i)=>'PRIV-'+String(i+1).padStart(2,'0')))
  for(const key of ['fixtureVerified','outputScanVerified','persistenceVerified','importVerified','shutdownVerified','catalogRestartVerified','privacyRestartVerified']){
    assert.equal(privacyContractReport({...complete,[key]:false}).ok,false)
  }
})
test('artifact runs cannot claim source-only restart contracts',()=>{
  const r=privacyContractReport({...complete,packaged:true,privacyRestartVerified:false})
  assert.equal(r.ok,false)
  for(const id of ['PRIV-07','PRIV-11','PRIV-16'])assert.equal(r.checks.find(c=>c.id===id)?.status,'not-run')
})
test('Linux legacy basic_text is only classified unverified and report does not disclose arbitrary input',()=>{
  const linux={...complete,platform:'linux',provider:{available:true,legacyBackend:'basic_text',assurance:'unverified'}}
  assert.equal(privacyContractReport(linux).ok,true)
  const invalid=privacyContractReport({...linux,provider:{...linux.provider,assurance:'platform-available'}})
  assert.equal(invalid.ok,false)
  const extra=privacyContractReport({...complete,provider:{available:true,legacyBackend:'private-value',assurance:'platform-available'}})
  assert.equal(extra.ok,false);assert.equal(JSON.stringify(extra).includes('private-value'),false)
})
