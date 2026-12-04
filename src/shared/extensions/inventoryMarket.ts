export const MAX_VISIBLE_ROWS=100
export type VisibleSlice<T>=Readonly<{status:'partial'|'empty'|'unavailable';rows:readonly Readonly<T>[]}>
export type InventoryRow={name:string;quantity:number}
export type MarketRow={name:string;gold:number}
export type InventorySnapshot=VisibleSlice<InventoryRow>
export type MarketSnapshot=VisibleSlice<MarketRow>
