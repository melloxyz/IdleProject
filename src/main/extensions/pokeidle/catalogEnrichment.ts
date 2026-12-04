import type {CatalogSnapshot,InventorySnapshot,InventoryRow} from '../../../shared/extensions/inventoryMarket'
// Use only the current same-account scoped inventory sample, never a name-only join.
export function enrichCatalog(catalog:CatalogSnapshot,inventory:InventorySnapshot|undefined):CatalogSnapshot{
 if(!inventory||inventory.status==='unavailable'||catalog.status==='unavailable')return catalog
 const byId=new Map<number,InventoryRow|null>()
 for(const row of inventory.rows){
  if(row.itemId===undefined)continue
  byId.set(row.itemId,byId.has(row.itemId)?null:row)
 }
 return Object.freeze({...catalog,rows:Object.freeze(catalog.rows.map(row=>{
  const match=row.kind==='item'&&row.itemId!==undefined?byId.get(row.itemId):null
  if(!match)return row
  return Object.freeze({...row,...(!row.sprite&&match.sprite?{sprite:match.sprite}:{}),...(!row.category&&match.category?{category:match.category}:{})})
 }))})
}
