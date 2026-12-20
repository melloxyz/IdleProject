import {createHash,verify,type KeyObject} from 'node:crypto'
import {compareVersions,isBrowserDigest,parseDescriptor,type BrowserDescriptor} from '@shared/browserExtensions/contract'
import {parseExtensionJson} from '@shared/extensions/manifest'

export const browserUpdateLimits=Object.freeze({indexBytes:512*1024,wireBytes:700*1024,releases:128,validitySeconds:30*86400,futureSkewSeconds:300})
const domain='IdleProject-BrowserExtensions/index/v1\0'
const fail=():never=>{throw Error('Browser extension index rejected')}
const digest=(data:Uint8Array)=>createHash('sha256').update(data).digest('hex')
function fields(value:unknown,keys:readonly string[]):Record<string,unknown>{
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length!==keys.length||keys.some(k=>!Object.hasOwn(value,k)))return fail()
  return value as Record<string,unknown>
}
function integer(value:unknown):number{
  if(typeof value!=='number'||!Number.isSafeInteger(value)||value<1)return fail()
  return value
}
function decode(bytes:Uint8Array,limit:number,tokens:number):unknown{
  if(!bytes.length||bytes.length>limit)return fail()
  return parseExtensionJson(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes),limit,tokens)
}
function b64(value:unknown,max:number,exact?:number):Buffer{
  if(typeof value!=='string'||value.length>Math.ceil(max/3)*4)return fail()
  const bytes=Buffer.from(value,'base64')
  if(bytes.length>max||(exact!==undefined&&bytes.length!==exact)||bytes.toString('base64')!==value)return fail()
  return bytes
}
export type ReviewedRelease=Readonly<{descriptor:BrowserDescriptor;rollbackDigest:string|null}>
export type BrowserUpdateIndex=Readonly<{
  revision:number;issuedAt:number;expiresAt:number;digest:string;
  releases:readonly ReviewedRelease[];revokedDigests:readonly string[]
}>
export function sameBrowserDescriptor(a:BrowserDescriptor,b:BrowserDescriptor):boolean{
  try{return JSON.stringify(parseDescriptor(a,true))===JSON.stringify(parseDescriptor(b,true))}catch{return false}
}
const sameRelease=(a:ReviewedRelease,b:ReviewedRelease)=>sameBrowserDescriptor(a.descriptor,b.descriptor)&&a.rollbackDigest===b.rollbackDigest
/** The signed index is cumulative. Historical descriptors cannot be rewritten or
 * dropped; revocation is permanent. No network-supplied signing key. */
export function authenticateBrowserIndex(bytes:Uint8Array,key:KeyObject|null,allowLoopback=false):BrowserUpdateIndex{
  if(!key||key.type!=='public'||key.asymmetricKeyType!=='ed25519')return fail()
  const wire=fields(decode(bytes,browserUpdateLimits.wireBytes,32),['schemaVersion','index','signature'])
  if(wire.schemaVersion!==1)return fail()
  const payload=b64(wire.index,browserUpdateLimits.indexBytes),sig=b64(wire.signature,64,64)
  if(!verify(null,Buffer.concat([Buffer.from(domain),payload]),key,sig))return fail()
  const raw=fields(decode(payload,browserUpdateLimits.indexBytes,100_000),['schemaVersion','revision','issuedAt','expiresAt','releases','revokedDigests'])
  if(raw.schemaVersion!==1)return fail()
  const revision=integer(raw.revision),issuedAt=integer(raw.issuedAt),expiresAt=integer(raw.expiresAt)
  if(expiresAt<=issuedAt||expiresAt-issuedAt>browserUpdateLimits.validitySeconds||
    !Array.isArray(raw.releases)||raw.releases.length>browserUpdateLimits.releases||
    !Array.isArray(raw.revokedDigests)||raw.revokedDigests.length>browserUpdateLimits.releases||
    !raw.revokedDigests.every(isBrowserDigest)||new Set(raw.revokedDigests).size!==raw.revokedDigests.length)return fail()
  const releases=raw.releases.map((value):ReviewedRelease=>{
    const entry=fields(value,['descriptor','rollbackDigest']),descriptor=parseDescriptor(entry.descriptor,allowLoopback)
    if(entry.rollbackDigest!==null&&!isBrowserDigest(entry.rollbackDigest))return fail()
    return Object.freeze({descriptor,rollbackDigest:entry.rollbackDigest})
  })
  const seen=new Set<string>()
  for(const entry of releases){
    const d=entry.descriptor
    if(seen.has(d.digest))return fail()
    seen.add(d.digest)
    for(const other of releases){
      const o=other.descriptor
      if(other===entry||o.id!==d.id)continue
      if(o.gameId!==d.gameId||o.scope.origin!==d.scope.origin||compareVersions(o.version,d.version)===0)return fail()
    }
    if(entry.rollbackDigest!==null){
      const prior=releases.find(r=>r.descriptor.digest===entry.rollbackDigest)?.descriptor
      if(!prior||prior.id!==d.id||prior.engineMajor!==d.engineMajor||prior.policyDigest!==d.policyDigest||compareVersions(prior.version,d.version)>=0)return fail()
    }
  }
  if(raw.revokedDigests.some(d=>!seen.has(d)))return fail()
  return Object.freeze({revision,issuedAt,expiresAt,digest:digest(payload),releases:Object.freeze(releases),revokedDigests:Object.freeze([...raw.revokedDigests])})
}
export function browserIndexFresh(index:BrowserUpdateIndex,now:number):boolean{
  return Number.isSafeInteger(now)&&now>0&&index.issuedAt-now<=browserUpdateLimits.futureSkewSeconds&&now<index.expiresAt
}
export function acceptBrowserIndex(previous:BrowserUpdateIndex|null,next:BrowserUpdateIndex,now:number):'new'|'same'{
  if(!browserIndexFresh(next,now))return fail()
  if(!previous)return 'new'
  if(next.revision<previous.revision||next.issuedAt<previous.issuedAt)return fail()
  if(next.revision===previous.revision)return next.digest===previous.digest?'same':fail()
  for(const old of previous.releases){
    if(!next.releases.some(r=>sameRelease(r,old)))return fail()
  }
  if(previous.revokedDigests.some(d=>!next.revokedDigests.includes(d)))return fail()
  for(const entry of next.releases){
    const d=entry.descriptor
    if(previous.releases.some(r=>sameRelease(r,entry)))continue
    if(previous.releases.some(r=>r.descriptor.id===d.id&&compareVersions(r.descriptor.version,d.version)>=0))return fail()
  }
  return 'new'
}
export function reviewedBrowserRelease(index:BrowserUpdateIndex|null,descriptor:BrowserDescriptor,engineMajor:number,now:number):ReviewedRelease|null{
  if(!index||!browserIndexFresh(index,now)||descriptor.engineMajor!==engineMajor||index.revokedDigests.includes(descriptor.digest))return null
  return index.releases.find(r=>sameBrowserDescriptor(r.descriptor,descriptor))??null
}
export function latestBrowserRelease(index:BrowserUpdateIndex|null,id:string,engineMajor:number,now:number):ReviewedRelease|null{
  if(!index)return null
  // Never silently downgrade because the latest release is incompatible/revoked.
  const latest=index.releases.filter(r=>r.descriptor.id===id).sort((a,b)=>compareVersions(b.descriptor.version,a.descriptor.version))[0]
  return latest?reviewedBrowserRelease(index,latest.descriptor,engineMajor,now):null
}
