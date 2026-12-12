import {compareVersions,releaseChannel} from './release-policy.mjs'
export function validateTransition(previous,next){
  for(const item of [previous,next]){
    if(!item||releaseChannel(item.version)!=='stable'||typeof item.sha256!=='string'||item.sha256.length!==64||!/^[a-f0-9]{64}$/.test(item.sha256))throw Error('Invalid stable release identity')
  }
  if(compareVersions(next.version,previous.version)<=0||next.sha256===previous.sha256)throw Error('Expected distinct increasing stable releases')
  return true
}
export function verifyTransitionPhase({result,shutdown,nonce,phase,version,portable}){
  if(typeof nonce!=='string'||nonce.length!==32||!/^[a-f0-9]{32}$/.test(nonce)||!['seed','check'].includes(phase)||typeof portable!=='boolean'||
    result?.ok!==true||result.nonce!==nonce||result.phase!==phase||result.accounts!==3||result.version!==version||
    shutdown?.ok!==true||shutdown.shutdown!==true||shutdown.portable!==portable||shutdown.version!==version)throw Error('Release transition evidence mismatch')
  return true
}
