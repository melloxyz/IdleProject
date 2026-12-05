import {marketplaceAsset,marketplaceLimits,selectCompatibleRelease,type MarketplaceRelease,type MarketplaceCatalog} from '@shared/marketplace/catalog'
import {legacyCompanionMigration} from '@shared/marketplace/legacy'
import type {PackageProvenance} from '@shared/marketplace/policy'
import type {MarketplaceView} from '@shared/marketplace/view'
import type {ExtensionManifest} from '@shared/extensions/manifest'
import {decodeUtf8,digestBytes,inspectPackageText,type LocalPackage} from '../extensions/localPackage'

import {validateMarketplaceInstall,type MarketplaceInstallRequest} from '@shared/marketplace/request'
type Installed=Readonly<{manifest:ExtensionManifest;digest:string;provenance?:PackageProvenance}>
export type InstallSelection=Readonly<{release:MarketplaceRelease;publisher:MarketplaceCatalog['entries'][number]['publisher'];legacyMigration:boolean}>
const hash=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9]{64}$/.exec(x)?.[0]===x
export function selectInstallRelease(view:MarketplaceView,request:MarketplaceInstallRequest,host:string,installed:readonly Installed[]):InstallSelection{
  if(!validateMarketplaceInstall(request)||!view.fresh||!view.catalog||view.catalogDigest!==request.catalogDigest)throw Error('stale catalog')
  const local=installed.find(e=>e.manifest.id===request.id)
  if((local?.digest??null)!==request.previousDigest)throw Error('stale installed package')
  const entry=view.catalog.entries.find(e=>e.releases[0].manifest.id===request.id)
  // A local package cannot be silently replaced by a marketplace package with the same ID.
  if(!entry)throw Error('unrecognized installed identity')
  const release=selectCompatibleRelease(view.catalog,request.id,host,local?.manifest.version,view.revokedDigests)
  if(!release||release.sha256!==request.sha256)throw Error('release not eligible')
  const exact=local&&entry.releases.some(r=>r.sha256===local.digest&&r.manifest.version===local.manifest.version)
  const legacyMigration=!!local&&!exact&&legacyCompanionMigration({id:local.manifest.id,version:local.manifest.version,digest:local.digest,provenance:local.provenance},entry.publisher,release)
  if(local&&!exact&&!legacyMigration)throw Error('unrecognized installed identity')
  return Object.freeze({release,publisher:entry.publisher,legacyMigration})
}
function redirectTarget(value:string|null):string{
  if(!value||value.length>8192)throw Error('invalid asset redirect')
  const url=new URL(value)
  if(url.protocol!=='https:'||url.hostname!=='release-assets.githubusercontent.com'||url.port||url.username||url.password||url.hash||
    !(/^\/github-production-release-asset-[0-9]+\/[a-zA-Z0-9-]+$/.test(url.pathname)||/^\/github-production-release-asset\/[0-9]+\/[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(url.pathname)))throw Error('invalid asset redirect')
  return url.href
}
export async function downloadMarketplacePackage(release:MarketplaceRelease,host:string,fetcher:typeof fetch=fetch):Promise<LocalPackage>{
  if(!Number.isSafeInteger(release.size)||release.size<1||release.size>marketplaceLimits.packageBytes||!hash(release.sha256))throw Error('invalid asset descriptor')
  const options:RequestInit={redirect:'manual',credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store',signal:AbortSignal.timeout(20_000)}
  let url=marketplaceAsset(release)
  let response=await fetcher(url,options)
  if(response.redirected||(response.url&&response.url!==url)){await response.body?.cancel().catch(()=>undefined);throw Error('unexpected redirect')}
  if([301,302,303,307,308].includes(response.status)){
    await response.body?.cancel().catch(()=>undefined)
    url=redirectTarget(response.headers.get('location'))
    response=await fetcher(url,options)
  }
  const length=response.headers.get('content-length')
  if(response.status!==200||!response.body||response.redirected||(response.url&&response.url!==url)||(length!==null&&Number(length)!==release.size)){
    await response.body?.cancel().catch(()=>undefined);throw Error('asset response rejected')
  }
  const reader=response.body.getReader(),bytes=Buffer.alloc(release.size)
  let offset=0
  try{
    for(;;){
      const item=await reader.read();if(item.done)break
      if(offset+item.value.length>bytes.length)throw Error('asset exceeds signed size')
      bytes.set(item.value,offset);offset+=item.value.length
    }
  }finally{await reader.cancel().catch(()=>undefined);reader.releaseLock()}
  if(offset!==release.size||digestBytes(bytes)!==release.sha256)throw Error('asset integrity mismatch')
  const pkg=inspectPackageText(decodeUtf8(bytes),host)
  if(pkg.digest!==release.sha256||JSON.stringify(pkg.manifest)!==JSON.stringify(release.manifest))throw Error('asset manifest mismatch')
  return pkg
}
