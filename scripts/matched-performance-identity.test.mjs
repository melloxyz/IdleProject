import {test} from 'node:test'
import assert from 'node:assert/strict'
import {selectComparisonIdentity,publicBenchmarkFailure} from './matched-performance-identity.mjs'
const base='a'.repeat(40),commit='b'.repeat(40)
const hosted={commit,status:'',baseline:base,githubActions:'true',runnerEnvironment:'github-hosted',githubSha:commit,scenario:'core',isAncestor:true}
test('hosted comparison requires exact clean candidate and distinct ancestor baseline',()=>{
 assert.deepEqual(selectComparisonIdentity(hosted),{baseline:base,candidate:commit,localOnly:false})
 for(const patch of [{status:' M src/main/index.ts'},{baseline:commit},{baseline:'main'},{githubSha:base},{runnerEnvironment:'self-hosted'},{isAncestor:false},{scenario:'idle'}])assert.throws(()=>selectComparisonIdentity({...hosted,...patch}))
 assert.throws(()=>selectComparisonIdentity({...hosted,baseline:undefined}))
 assert.throws(()=>selectComparisonIdentity({...hosted,githubActions:undefined}))
 assert.deepEqual(selectComparisonIdentity({commit,status:' M file',scenario:'core'}),{baseline:commit,candidate:commit,localOnly:true})
})
test('public failure diagnostic cannot disclose raw output or arbitrary event labels',()=>{
 const text='secret-token\nSustained window diagnostic: {"phase":"visible","completedSamples":12,"events":["show","minimize"]}\nError: Sustained window visibility mismatch: visible; observed=minimized\n'
 assert.deepEqual(publicBenchmarkFailure(text),{category:'window-visibility',phase:'visible',observed:'minimized',completedSamples:12,events:['show','minimize']})
 const bad=text.replace('"minimize"','"secret-token"')
 assert.deepEqual(publicBenchmarkFailure(bad),{category:'window-visibility',phase:'visible',observed:'minimized'})
 assert.deepEqual(publicBenchmarkFailure('Error: Companion verification failed: 1; isolation; stage=ui\nSECRET'),{category:'companion-ui'})
 assert.deepEqual(publicBenchmarkFailure('arbitrary secret'),{category:'unclassified'})
})
