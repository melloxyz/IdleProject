import type {MarketplaceInstallRequest} from '@shared/marketplace/request'
import type {MarketplaceCatalogService} from './service'
import {downloadMarketplacePackage,selectInstallRelease,type InstallSelection} from './install'
import type {ExtensionRegistry} from '../extensions/registry'

export type MarketplaceReview=ReturnType<ExtensionRegistry['reviewMarketplace']>
export async function installFromMarketplace(options:{
  request:MarketplaceInstallRequest;service:MarketplaceCatalogService;registry:ExtensionRegistry;host:string
  active:()=>boolean;confirm:(selection:InstallSelection,review:MarketplaceReview)=>Promise<boolean>
  beforeCommit:()=>void;fetcher?:typeof fetch
}):Promise<'ok'|'cancelled'>{
  const {request,service,registry,host,active,confirm,beforeCommit,fetcher}=options
  if(!active())return 'cancelled'
  const selection=selectInstallRelease(await service.inspect(),request,host,registry.list())
  if(!active())return 'cancelled'
  const pkg=await downloadMarketplacePackage(selection.release,host,fetcher)
  if(!active())return 'cancelled'
  const review=registry.reviewMarketplace(pkg)
  if(review.digest!==request.sha256||review.previousDigest!==request.previousDigest)throw Error('stale package review')
  if(!await confirm(selection,review)||!active())return 'cancelled'
  await service.withFreshCatalog(request.catalogDigest,async current=>{
    const next=selectInstallRelease(current,request,host,registry.list())
    if(!active()||JSON.stringify(selection)!==JSON.stringify(next))throw Error('stale confirmation')
    const source=selection.publisher.namespace==='idleproject'?'marketplace-official':'marketplace-community'
    beforeCommit()
    await registry.installMarketplace(pkg,review,source,()=>active()&&service.currentCatalogFresh(request.catalogDigest))
  })
  return 'ok'
}
