import {compareVersions,releaseChannel} from './release-policy.mjs'
const sha=v=>typeof v==='string'&&v.length===40&&/^[a-f0-9]+$/.test(v)
export function recoveryPhaseIdentity(previous,next,phase){
 if(!['seed','interrupt','check'].includes(phase)||!previous||!next||!sha(previous.commit)||!sha(next.commit)||previous.commit===next.commit||
    previous.packaged!==false||previous.portable!==false||next.portable!==false||typeof next.packaged!=='boolean'||
    releaseChannel(previous.version)!=='stable'||releaseChannel(next.version)!=='stable'||compareVersions(next.version,previous.version)<=0)throw Error('Expected distinct earlier source and later non-Portable candidate')
 return phase==='check'?next:previous
}
export function validateRecoveryJournal(journal,ids){
 if(!Array.isArray(ids)||ids.length!==4||new Set(ids).size!==4||ids.some(id=>typeof id!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(id)||id.length!==36)||
   journal?.format!==1||!Array.isArray(journal.entries)||journal.entries.length!==2||
   ![[ids[0],'pending'],[ids[1],'clear-pending']].every(([id,state])=>journal.entries.some(e=>Array.isArray(e)&&e.length===2&&e[0]===id&&e[1]===state)))throw Error('Invalid interrupted recovery journal identity')
 return true
}
