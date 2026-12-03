import { join } from 'node:path'
import bundledCatalog from '../../catalog/games.json'
import { parseCatalog } from '@shared/catalog/validation'
import { CatalogDisk, hashBytes } from './catalog/disk'

/** Called only by the isolated verification entrypoint; never part of the public inventory. */
export async function seedHubFixture(profile: string): Promise<void> {
  const disk = new CatalogDisk(join(profile,'games-catalog-verify'))
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNwSGgAAAIEASHL15SiAAAAAElFTkSuQmCC', 'base64')
  const sha256 = hashBytes(png)
  const entry = (id:string,name:string,category:string) => ({
    id,name,description:{en:'Synthetic catalog fixture',pt:'Aventura épica'},canonicalUrl:'https://example.com/'+id,
    categories:[category],tags:['fixture'],enabled:true,reviewedAt:'2026-12-03',sources:['https://example.com/about']
  })
  const entries = [
    {...entry('fixture-alpha','Fixture Alpha','idle'),featuredOrder:1,image:{kind:'asset',path:'catalog/assets/fixture-alpha.png',sha256},referral:{url:'https://example.com/fixture-alpha?ref=fixture',disclosure:{en:'Synthetic disclosure only',pt:'Indicação de teste'}}},
    {...entry('fixture-beta','Fixture Beta','rpg'),partner:{order:1,paid:true,disclosure:{en:'Synthetic sponsored placement',pt:'Patrocinio demonstrativo'}}},
    {...entry('fixture-disabled','Fixture Disabled','idle'),enabled:false},
    ...parseCatalog(JSON.stringify(bundledCatalog)).entries.filter(item => !item.id.startsWith('fixture-') && item.enabled && item.image?.kind === 'asset').slice(0,4).map(item=>({...item,partner:undefined,featuredOrder:undefined}))
  ]
  await disk.saveImage(sha256,png)
  await disk.save({raw:JSON.stringify({schemaVersion:2,revision:Number.MAX_SAFE_INTEGER,entries}),etag:null,checkedAt:0})
}
