import {MAX_VISIBLE_ROWS,type VisibleSlice,type InventoryRow,type MarketRow} from '../../../shared/extensions/inventoryMarket'
function exact(value:unknown,keys:readonly string[]):value is Record<string,unknown>{
 return !!value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).length===keys.length&&keys.every(k=>Object.hasOwn(value,k))
}
function field(raw:Record<string,unknown>,key:string):unknown{return Object.getOwnPropertyDescriptor(raw,key)?.value}
function name(raw:unknown):string|null{
 if(typeof raw!=='string'||raw.length>120||/[\p{Cc}\p{Cf}]/u.test(raw))return null
 return raw.trim()||null
}
function count(raw:unknown):number|null{
 if(typeof raw!=='string'||raw.length>32)return null
 const text=raw.trim()
 if(!/^(?:[0-9]+|[0-9]{1,3}(?:\.[0-9]{3})+|[0-9]{1,3}(?:,[0-9]{3})+)$/.test(text))return null
 const n=Number(text.replace(/[.,]/g,''))
 return Number.isSafeInteger(n)&&n>=0?n:null
}
function slice<T>(raw:unknown,project:(v:unknown)=>T|null,allowEmpty:boolean):VisibleSlice<T>{
 const unavailable=():VisibleSlice<T>=>Object.freeze({status:'unavailable',rows:Object.freeze([])})
 if(!exact(raw,['rows','empty','truncated']))return unavailable()
 const rows=field(raw,'rows'),empty=field(raw,'empty'),truncated=field(raw,'truncated')
 if(!Array.isArray(rows)||rows.length>MAX_VISIBLE_ROWS||typeof empty!=='boolean'||typeof truncated!=='boolean'||(empty&&(rows.length||truncated)))return unavailable()
 const projected=rows.map(project).filter((v):v is T=>v!==null).map(v=>Object.freeze(v))
 if(!projected.length)return empty&&allowEmpty?Object.freeze({status:'empty',rows:Object.freeze([])}):unavailable()
 return Object.freeze({status:'partial',rows:Object.freeze(projected)})
}
export function projectInventory(raw:unknown):VisibleSlice<InventoryRow>{
 return slice(raw,v=>{
  if(!exact(v,['name','quantity']))return null
  const label=name(field(v,'name')),quantity=count(field(v,'quantity'))
  return label!==null&&quantity!==null?{name:label,quantity}:null
 },true)
}
export function projectMarket(raw:unknown):VisibleSlice<MarketRow>{
 return slice(raw,v=>{
  if(!exact(v,['name','gold']))return null
  const label=name(field(v,'name')),gold=count(field(v,'gold'))
  return label!==null&&gold!==null?{name:label,gold}:null
 },false)
}
