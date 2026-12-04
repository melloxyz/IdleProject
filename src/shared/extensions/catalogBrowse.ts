import type { CatalogRow,CatalogCategory } from './inventoryMarket'
export type BrowseCategory=CatalogCategory|'unknown'
export type CatalogFilters={query:string;kind:'all'|'item'|'species';category:'all'|BrowseCategory;sort:'name'|'price-asc'|'price-desc'}
const normalized=(value:string)=>value.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().trim()
export function catalogCategories(rows:readonly CatalogRow[]):BrowseCategory[]{
 return [...new Set(rows.filter(r=>r.kind==='item').map(r=>r.category??'unknown' as const))].sort()
}
export function filterCatalog(rows:readonly CatalogRow[],filters:CatalogFilters,locale:string):CatalogRow[]{
 const q=normalized(filters.query.slice(0,120))
 const collator=new Intl.Collator(locale,{sensitivity:'base',numeric:true})
 return rows.filter(r=>(filters.kind==='all'||r.kind===filters.kind)&&(filters.category==='all'||r.kind==='item'&&(r.category??'unknown')===filters.category)&&normalized(r.name).includes(q)).sort((a,b)=>(filters.sort==='price-asc'?a.gold-b.gold:filters.sort==='price-desc'?b.gold-a.gold:0)||collator.compare(a.name,b.name))
}
