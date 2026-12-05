import {type MarketplaceCatalog,type MarketplaceRelease,selectCompatibleRelease} from './catalog'
import {legacyCompanionMigration} from './legacy'
import type {PackageProvenance} from './policy'
import {extensionCompatible} from '../extensions/manifest'
import {compareUpdateVersions,updateChannel} from '../updatePolicy'
import type {Locale} from '../types'

export type MarketplaceStatus='unconfigured'|'unavailable'|'fresh'|'offline-fresh'|'expired'|'clock-rollback'|'rejected'|'storage-error'
export type MarketplaceView=Readonly<{status:MarketplaceStatus;catalog:MarketplaceCatalog|null;catalogDigest:string|null;revokedDigests:readonly string[];checkedAt:number|null;fresh:boolean}>
export type MarketplaceCommand={kind:'inspect'|'refresh'|'stale'}
export function validateMarketplaceCommand(value:unknown):value is MarketplaceCommand{
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length!==1||!Object.hasOwn(value,'kind'))return false
  return ['inspect','refresh','stale'].includes((value as MarketplaceCommand).kind)
}
type Installed=Readonly<{id:string;version:string;digest:string;provenance?:PackageProvenance}>
type Options={locale:Locale;host:string;query:string;category:string;gameOrigin:string;revokedDigests:readonly string[];installed:readonly Installed[];fresh:boolean}
export type MarketplaceRow=Readonly<{release:MarketplaceRelease;publisher:MarketplaceCatalog['entries'][number]['publisher'];category:MarketplaceCatalog['entries'][number]['category'];compatible:boolean;revoked:boolean;installed:Installed|null;update:MarketplaceRelease|null;official:boolean;legacyMigration:boolean}>
const normalize=(v:string)=>v.normalize('NFKC').toLowerCase().trim()
export function marketplaceRows(catalog:MarketplaceCatalog,options:Options):MarketplaceRow[]{
  const {locale,host,category,gameOrigin,installed,fresh}=options
  const query=normalize(options.query.slice(0,256)),revoked=new Set([...options.revokedDigests,...catalog.revocations.map(r=>r.sha256)])
  const rows:MarketplaceRow[]=[]
  for(const entry of catalog.entries){
    if(category&&category!==entry.category)continue
    const stable=entry.releases.filter(r=>updateChannel(r.manifest.version)==='stable').sort((a,b)=>compareUpdateVersions(b.manifest.version,a.manifest.version))
    const id=entry.releases[0].manifest.id
    const release=selectCompatibleRelease(catalog,id,host,undefined,[...revoked])??stable[0]
    if(!release)continue
    const m=release.manifest
    if(gameOrigin&&m.scope.kind==='game'&&!m.scope.origins.includes(gameOrigin))continue
    if(query&&!normalize([m.id,m.name[locale]??m.name.en,m.description[locale]??m.description.en,entry.publisher.githubLogin].join(' ')).includes(query))continue
    const local=installed.find(e=>e.id===id)??null
    const exactLocal=local&&entry.releases.some(r=>r.manifest.version===local.version&&r.sha256===local.digest)
    const candidate=fresh&&local?selectCompatibleRelease(catalog,id,host,local.version,[...revoked]):null
    const legacyMigration=!!local&&!exactLocal&&!!candidate&&legacyCompanionMigration(local,entry.publisher,candidate)
    const update=exactLocal||legacyMigration?candidate:null
    rows.push({release,publisher:entry.publisher,category:entry.category,compatible:extensionCompatible(m,host),revoked:revoked.has(release.sha256),installed:local,update,legacyMigration,official:entry.publisher.namespace==='idleproject'&&entry.publisher.githubId===93786073})
  }
  return rows.sort((a,b)=>(a.release.manifest.name[locale]??a.release.manifest.name.en).localeCompare(b.release.manifest.name[locale]??b.release.manifest.name.en,locale))
}
