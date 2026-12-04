export const MAX_VISIBLE_ROWS=100
export type VisibleSlice<T>=Readonly<{status:'partial'|'empty'|'unavailable';rows:readonly Readonly<T>[]}>
export type InventoryRow={name:string;quantity:number;sprite?:string}
export type MarketRow={name:string;gold:number;unit?:true;sprite?:string}
export type InventorySnapshot=VisibleSlice<InventoryRow>
export type MarketSnapshot=VisibleSlice<MarketRow>
export type CatalogRow={name:string;gold:number;kind:'item'|'species'}
export type CatalogSnapshot=VisibleSlice<CatalogRow>
