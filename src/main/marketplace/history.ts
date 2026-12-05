import { createHash } from 'node:crypto'
import { catalogAcceptance, type MarketplaceCatalog } from '@shared/marketplace/catalog'
import { updateChannel } from '@shared/updatePolicy'
import type { AuthenticatedMarketplaceBundle, MarketplaceDelegation } from './trust'

type Revocation=MarketplaceCatalog['revocations'][number]
type Publisher=Readonly<{namespace:string;githubId:number}>
type Release=Readonly<{id:string;version:string;sha256:string;descriptorHash:string;releaseId:number;assetId:number}>
type Head=Readonly<{revision:number;sha256:string}>
export type MarketplaceHistory=Readonly<{head:Head|null;delegation:MarketplaceDelegation|null;publishers:readonly Publisher[];releases:readonly Release[];revocations:readonly Revocation[]}>
export const historyLimits=Object.freeze({publishers:2000,releases:10_000,revocations:10_000})
const fail=(reason:string):never=>{throw Error('Marketplace history: '+reason)}
const hash=(v:string)=>createHash('sha256').update(v).digest('hex')
const identity=(v:{id:string;version:string})=>v.id+'@'+v.version
const integer=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>0
const matches=(v:unknown,re:RegExp):v is string=>typeof v==='string'&&re.exec(v)?.[0]===v
const digest=(v:unknown):v is string=>matches(v,/^[a-f0-9]{64}$/)
const id=(v:unknown):v is string=>matches(v,/^[a-z][a-z0-9-]{0,31}\.[a-z][a-z0-9-]{0,31}$/)
const version=(v:unknown):v is string=>{if(typeof v!=='string')return false;try{updateChannel(v);return true}catch{return false}}
const fields=(v:unknown,names:string[]):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===names.length&&names.every(n=>Object.hasOwn(v,n))
const frozen=<T>(values:T[])=>Object.freeze(values.map(v=>Object.freeze(v)))
export const emptyMarketplaceHistory=():MarketplaceHistory=>Object.freeze({head:null,delegation:null,publishers:Object.freeze([]),releases:Object.freeze([]),revocations:Object.freeze([])})

function indices(h:MarketplaceHistory){
  const publishers=new Map<string,Publisher>(), owners=new Map<number,string>(), releases=new Map<string,Release>(), revocations=new Map<string,Revocation>()
  const identities=new Map<string,string>(), digests=new Map<string,string>(), assetIds=new Map<number,string>(), releaseIds=new Map<number,string>()
  function bind<K,V>(m:Map<K,V>,k:K,v:V){if(m.has(k)&&m.get(k)!==v)fail('identity changed');m.set(k,v)}
  function publish(p:Publisher){
    if(publishers.has(p.namespace)&&publishers.get(p.namespace)?.githubId!==p.githubId)fail('publisher changed')
    bind(owners,p.githubId,p.namespace);publishers.set(p.namespace,p)
  }
  function bindPackage(v:{id:string;version:string;sha256:string}){
    const k=identity(v);bind(identities,k,v.sha256);bind(digests,v.sha256,k)
  }
  function addRelease(r:Release){
    bindPackage(r);const k=identity(r),old=releases.get(k)
    if(old&&(old.descriptorHash!==r.descriptorHash||old.assetId!==r.assetId||old.releaseId!==r.releaseId))fail('immutable release changed')
    bind(assetIds,r.assetId,k);bind(releaseIds,r.releaseId,k);releases.set(k,r)
  }
  function revoke(r:Revocation){bindPackage(r);if(!revocations.has(r.sha256))revocations.set(r.sha256,r)}
  h.publishers.forEach(publish);h.releases.forEach(addRelease);h.revocations.forEach(revoke)
  return {publishers,releases,revocations,publish,addRelease,revoke}
}
function collect(i:ReturnType<typeof indices>,head:Head|null,delegation:MarketplaceDelegation|null):MarketplaceHistory{
  if(i.publishers.size>historyLimits.publishers||i.releases.size>historyLimits.releases||i.revocations.size>historyLimits.revocations)fail('history full')
  return Object.freeze({head:head?Object.freeze({...head}):null,delegation:delegation?Object.freeze({...delegation}):null,
    publishers:frozen([...i.publishers.values()]),releases:frozen([...i.releases.values()]),revocations:frozen([...i.revocations.values()])})
}
// Persist only data obtained from a verified bundle. No historical publisher or digest is evicted.
export function advanceMarketplaceHistory(previous:MarketplaceHistory,next:AuthenticatedMarketplaceBundle):MarketplaceHistory{
  const {catalog,catalogDigest,delegation}=next
  if(previous.head&&catalogAcceptance(catalog,catalogDigest,catalog.issuedAt,previous.head)!=='fresh')fail('revision rollback or equivocation')
  const old=previous.delegation
  if(old&&(delegation.epoch<old.epoch||(delegation.epoch===old.epoch&&delegation.digest!==old.digest)||
      (delegation.epoch>old.epoch&&delegation.firstRevision<=old.lastRevision)))fail('delegation rollback, equivocation or overlap')
  const i=indices(previous)
  for(const e of catalog.entries){
    i.publish({namespace:e.publisher.namespace,githubId:e.publisher.githubId})
    for(const r of e.releases)i.addRelease({id:r.manifest.id,version:r.manifest.version,sha256:r.sha256,
      descriptorHash:hash(JSON.stringify(r)),releaseId:r.releaseId,assetId:r.assetId})
  }
  catalog.revocations.forEach(i.revoke)
  return collect(i,{revision:catalog.revision,sha256:catalogDigest},delegation)
}
// The local ledger is checksummed and atomically committed, not independently signed.
// Revalidate all shape/identity invariants and reconcile with the current authenticated bundle on reload.
export function restoreMarketplaceHistory(raw:unknown,current:AuthenticatedMarketplaceBundle):MarketplaceHistory{
  if(!fields(raw,['head','delegation','publishers','releases','revocations']))return fail('invalid ledger')
  if(!fields(raw.head,['revision','sha256'])||raw.head.revision!==current.catalog.revision||raw.head.sha256!==current.catalogDigest||
    JSON.stringify(raw.delegation)!==JSON.stringify(current.delegation))return fail('ledger head mismatch')
  const p=raw.publishers,r=raw.releases,v=raw.revocations
  if(!Array.isArray(p)||p.length>historyLimits.publishers||!Array.isArray(r)||r.length>historyLimits.releases||!Array.isArray(v)||v.length>historyLimits.revocations)return fail('invalid ledger size')
  for(const x of p)if(!fields(x,['namespace','githubId'])||!matches(x.namespace,/^[a-z][a-z0-9-]{0,31}$/)||!integer(x.githubId)||(x.namespace==='idleproject')!==(x.githubId===93786073))return fail('invalid publisher')
  for(const x of r)if(!fields(x,['id','version','sha256','descriptorHash','releaseId','assetId'])||!id(x.id)||!version(x.version)||!digest(x.sha256)||!digest(x.descriptorHash)||!integer(x.releaseId)||!integer(x.assetId))return fail('invalid release')
  for(const x of v)if(!fields(x,['id','version','sha256','reason'])||!id(x.id)||!version(x.version)||!digest(x.sha256)||(x.reason!=='security'&&x.reason!=='policy'&&x.reason!=='withdrawn'))return fail('invalid revocation')
  const h={head:{revision:current.catalog.revision,sha256:current.catalogDigest},delegation:current.delegation,publishers:p as Publisher[],releases:r as Release[],revocations:v as Revocation[]}
  const i=indices(h)
  if(i.publishers.size!==p.length||i.releases.size!==r.length||i.revocations.size!==v.length||r.some(x=>!i.publishers.has(x.id.split('.')[0])))return fail('duplicate or missing ledger identity')
  const restored=advanceMarketplaceHistory(h,current)
  if(restored.publishers.length!==p.length||restored.releases.length!==r.length||restored.revocations.length!==v.length)return fail('incomplete ledger')
  return restored
}
