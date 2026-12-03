import type { GameCatalog } from './types'
import { verifyRaster } from '../../main/catalog/raster'
import { parseCatalog } from './validation'

/** Offline publication gate for every entry, even disabled entries. */
export function validateCatalogPublication(catalog:GameCatalog,readAsset:(path:string)=>Buffer):void {
  for(const entry of catalog.entries) {
    const image=entry.image
    if(image?.kind==='asset' && !verifyRaster(readAsset(image.path),image.path,image.sha256)) throw Error('Invalid catalog asset: '+entry.id)
  }
}
export function assertCatalogRevision(previous:GameCatalog,next:GameCatalog):void {
  if(next.revision<previous.revision) throw Error('Catalog revision downgrade')
  const contents=(c:GameCatalog)=>JSON.stringify({...parseCatalog(JSON.stringify(c)),revision:0})
  if(next.revision===previous.revision && contents(previous)!==contents(next)) throw Error('Changed catalog requires a higher revision')
}
