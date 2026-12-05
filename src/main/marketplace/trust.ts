import { createHash, createPublicKey, verify, type KeyObject } from 'node:crypto'
import { parseExtensionJson } from '@shared/extensions/manifest'
import { catalogAcceptance, marketplaceLimits, parseMarketplaceCatalog, type MarketplaceCatalog } from '@shared/marketplace/catalog'

export const marketplaceTrustLimits=Object.freeze({
  bundleBytes: Math.ceil(marketplaceLimits.catalogBytes*4/3)+16_384,
  delegationBytes:4096, delegationSeconds:90*86400, revisionSpan:10_000
})
const domain='IdleProject-Marketplace/v1/'
const digest=(bytes:Uint8Array)=>createHash('sha256').update(bytes).digest('hex')
const fail=(code:string):never=>{throw new Error('Marketplace trust: '+code)}
const integer=(v:unknown):number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>0?v:fail('invalid integer')
function fields(v:unknown,names:readonly string[]):Record<string,unknown>{
  if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).length!==names.length||names.some(n=>!Object.hasOwn(v,n)))return fail('invalid fields')
  return v as Record<string,unknown>
}
function decode(bytes:Uint8Array,limit:number,tokens:number):unknown{
  if(bytes.byteLength>limit)return fail('size')
  return parseExtensionJson(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes),limit,tokens)
}
function base64(v:unknown,max:number,exact?:number):Buffer{
  if(typeof v!=='string'||v.length>Math.ceil(max/3)*4)return fail('invalid encoding')
  const b=Buffer.from(v,'base64')
  if(b.length>max||(exact!==undefined&&b.length!==exact)||b.toString('base64')!==v)return fail('invalid encoding')
  return b
}
function keyDer(key:KeyObject):Buffer{
  if(key.type!=='public'||key.asymmetricKeyType!=='ed25519')return fail('invalid public key')
  return key.export({type:'spki',format:'der'})
}
function signature(role:'delegation'|'catalog',bytes:Buffer,sig:Buffer,key:KeyObject):void{
  keyDer(key)
  if(!verify(null,Buffer.concat([Buffer.from(domain+role+'\0'),bytes]),key,sig))fail('invalid '+role+' signature')
}
export type MarketplaceDelegation=Readonly<{
  epoch:number;issuedAt:number;expiresAt:number;firstRevision:number;lastRevision:number;keyId:string;digest:string
}>
export type AuthenticatedMarketplaceBundle=Readonly<{
  catalog:MarketplaceCatalog;catalogDigest:string;delegation:MarketplaceDelegation
}>
// Only call with the application-pinned public key, never a network/cache/renderer-provided trust anchor.
// An explicit null anchor fails closed. Production provisioning belongs to CM5.
export function authenticateMarketplaceBundle(bytes:Uint8Array,root:KeyObject|null,now:number):AuthenticatedMarketplaceBundle{
  if(!root)return fail('root unavailable')
  integer(now)
  const rootDer=keyDer(root)
  const wire=fields(decode(bytes,marketplaceTrustLimits.bundleBytes,32),['schemaVersion','delegation','delegationSignature','catalog','catalogSignature'])
  if(wire.schemaVersion!==1)return fail('unsupported bundle')
  const db=base64(wire.delegation,marketplaceTrustLimits.delegationBytes), ds=base64(wire.delegationSignature,64,64)
  signature('delegation',db,ds,root)
  const d=fields(decode(db,marketplaceTrustLimits.delegationBytes,64),['schemaVersion','epoch','issuedAt','expiresAt','firstRevision','lastRevision','publicKey'])
  if(d.schemaVersion!==1)return fail('unsupported delegation')
  const epoch=integer(d.epoch),issuedAt=integer(d.issuedAt),expiresAt=integer(d.expiresAt)
  const firstRevision=integer(d.firstRevision),lastRevision=integer(d.lastRevision)
  if(expiresAt<=issuedAt||expiresAt-issuedAt>marketplaceTrustLimits.delegationSeconds||issuedAt-now>marketplaceLimits.futureSkewSeconds||now>=expiresAt||
      lastRevision<firstRevision||lastRevision-firstRevision>=marketplaceTrustLimits.revisionSpan)return fail('delegation validity')
  const der=base64(d.publicKey,44,44)
  const key=createPublicKey({key:der,format:'der',type:'spki'})
  if(!keyDer(key).equals(der)||rootDer.equals(der))return fail('invalid publication key')
  const cb=base64(wire.catalog,marketplaceLimits.catalogBytes),cs=base64(wire.catalogSignature,64,64)
  signature('catalog',cb,cs,key)
  const catalog=parseMarketplaceCatalog(cb),catalogDigest=digest(cb)
  if(catalog.revision<firstRevision||catalog.revision>lastRevision||catalog.issuedAt<issuedAt||catalog.expiresAt>expiresAt||
      catalogAcceptance(catalog,catalogDigest,now)!=='fresh')return fail('catalog validity')
  return Object.freeze({catalog,catalogDigest,delegation:Object.freeze({epoch,issuedAt,expiresAt,firstRevision,lastRevision,keyId:digest(der),digest:digest(db)})})
}
