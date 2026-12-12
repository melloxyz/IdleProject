import assert from 'node:assert/strict'
import { test } from 'node:test'
import { verifyPrivacyFixtureReport } from './privacy-output.mjs'
const expected={platform:'win32',arch:'x64',version:'0.4.32'}
const checks=['login','four-partitions','http-only','storage','service-worker','stale-worker','popup-frame','oauth-callback','reorder-navigation','close-reopen','active-output-privacy','clear-session','in-flight-network','cleanup-failure-retry','delete-account','delete-tab','scanner-control','workspace-ipc-diagnostics']
const fixture={schemaVersion:1,suite:'account-privacy-fixture',...expected,electronVersion:'45.6.0',durationMs:1500,ok:true,checks}
const output=value=>JSON.stringify(value)+'\n'
test('accepts exactly one complete and matching fixture report',()=>{
  assert.equal(verifyPrivacyFixtureReport(['other smoke\n'+output(fixture),''],expected),true)
})
test('rejects missing, duplicate, or unsuccessful reports',()=>{
  for(const streams of [['',''],[output(fixture)+output(fixture),''],['',output(fixture)],[output(fixture),output(fixture)],[output({...fixture,ok:false}),'']]){
    assert.throws(()=>verifyPrivacyFixtureReport(streams,expected),/Privacy fixture evidence/)
  }
})
test('rejects stale or incomplete identity and missing, duplicate, unknown or malformed checks',()=>{
  for(const changes of [{version:'0.4.31'},{platform:'linux'},{arch:'arm64'},{schemaVersion:2},{durationMs:-1},{electronVersion:null},{checks:checks.slice(1)},{checks:[...checks.slice(0,-1),checks[0]]},{checks:[...checks.slice(0,-1),'unknown-private-value']},{checks:null}]){
    assert.throws(()=>verifyPrivacyFixtureReport([output({...fixture,...changes}),''],expected),/Privacy fixture evidence/)
  }
})

test('UI diagnostics preserve only a fixed assertion category and never arbitrary output',async()=>{
  const {privacyFailureReason}=await import('./privacy-output.mjs')
  const stage='Isolation verification stage: ui\nIsolation verification failed '
  assert.equal(privacyFailureReason([stage+'Error: E2E timeout: RMT cards with decoded sprite\nsecret']), 'isolation; stage=ui; check=rmt-sprites')
  assert.equal(privacyFailureReason([stage+'Error: E2E timeout: rendered artwork synthetic-private-id']), 'isolation; stage=ui; check=catalog-artwork')
  assert.equal(privacyFailureReason([stage+'Error: E2E: arbitrary-private-value']), 'isolation; stage=ui')
})
