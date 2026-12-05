import type {MarketplaceCatalog,MarketplaceRelease} from './catalog'
import type {PackageProvenance} from './policy'
import {compareUpdateVersions,updateChannel} from '../updatePolicy'

type LegacyIdentity=Readonly<{id:string;version:string;digest:string;provenance?:PackageProvenance}>
type Publisher=MarketplaceCatalog['entries'][number]['publisher']
// Reproduced from the historical tracked sources and unchanged SDK packer.
// Both LF and CRLF resource bytes are recognized only as migration inputs.
const reviewed:Readonly<Record<string,readonly string[]>>=Object.freeze({
  '0.1.0':Object.freeze(['4f6520b9b7a9aed824341f858947c19fd5197ee9151bbed1552e4d4c9898948b','c9e6a9761cb05e4ff89527adfacb359f37d5ed4a42c70a73f59224fcc7a0c045']),
  '0.2.6':Object.freeze(['d0786e32ac83c09e3e2dfc43539b854aaf4d7762abec74bdbc147e02391c81ae','0a6d2e9bab0cc3371b1b62d603043de2616671919803039f3f18f976ad19c090']),
  '0.3.0':Object.freeze(['bf360b9370cc1c9498f1ff75b3d7cf4692b0e4f582a59fecfc730456593decfe','36e98a8701c0a8763d841ba59283b6c6ecc59cbfb3f7fa75a24a0475407bd175'])
})
export function legacyCompanionMigration(local:LegacyIdentity,publisher:Publisher,target:MarketplaceRelease):boolean{
  return local.provenance==='local-unverified'&&local.id==='idleproject.pokeidle'&&
    Object.hasOwn(reviewed,local.version)&&reviewed[local.version].includes(local.digest)&&
    publisher.namespace==='idleproject'&&publisher.githubId===93786073&&
    target.manifest.id===local.id&&updateChannel(target.manifest.version)==='stable'&&
    compareUpdateVersions(target.manifest.version,'0.3.1')>=0
}
