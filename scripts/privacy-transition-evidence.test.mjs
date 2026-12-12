import {test} from 'node:test'
import assert from 'node:assert/strict'
import {recoveryPhaseIdentity,validateRecoveryJournal} from './privacy-transition-evidence.mjs'
const previous={version:'0.4.33',commit:'a'.repeat(40),packaged:false,portable:false}
const next={version:'0.4.34',commit:'b'.repeat(40),packaged:true,portable:false}
test('older source seeds and interrupts; only candidate checks recovery',()=>{
 assert.deepEqual(recoveryPhaseIdentity(previous,next,'seed'),previous)
 assert.deepEqual(recoveryPhaseIdentity(previous,next,'interrupt'),previous)
 assert.deepEqual(recoveryPhaseIdentity(previous,next,'check'),next)
 assert.throws(()=>recoveryPhaseIdentity(previous,{...next,version:previous.version},'check'))
 assert.throws(()=>recoveryPhaseIdentity({...previous,packaged:true},next,'seed'))
 assert.throws(()=>recoveryPhaseIdentity(previous,{...next,portable:true},'check'))
 assert.throws(()=>recoveryPhaseIdentity(previous,next,'unknown'))
})
const ids=['a0b1c2d3-e4f5-4678-9abc-0123456789ab','b0b1c2d3-e4f5-4678-9abc-0123456789ab','c0b1c2d3-e4f5-4678-9abc-0123456789ab','d0b1c2d3-e4f5-4678-9abc-0123456789ab']
test('requires actual exact interrupted journal identities, not just counts',()=>{
 const journal={format:1,entries:[[ids[0],'pending'],[ids[1],'clear-pending']]}
 assert.equal(validateRecoveryJournal(journal,ids),true)
 for(const bad of [{...journal,format:2},{...journal,entries:[[ids[1],'pending'],[ids[0],'clear-pending']]},{...journal,entries:[[ids[0],'pending'],[ids[2],'clear-pending']]},{...journal,entries:[...journal.entries,[ids[3],'pending']]}])assert.throws(()=>validateRecoveryJournal(bad,ids))
 assert.throws(()=>validateRecoveryJournal(journal,[ids[0],ids[1],ids[2],ids[2]]))
})
