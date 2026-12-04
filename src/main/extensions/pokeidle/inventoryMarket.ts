import {MAX_VISIBLE_ROWS,CATALOG_CATEGORIES,type CatalogCategory,type VisibleSlice,type InventoryRow,type MarketRow,type CatalogRow} from '../../../shared/extensions/inventoryMarket'
function exact(value:unknown,keys:readonly string[]):value is Record<string,unknown>{
 return !!value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).length===keys.length&&keys.every(k=>Object.hasOwn(value,k))
}
function field(raw:Record<string,unknown>,key:string):unknown{return Object.getOwnPropertyDescriptor(raw,key)?.value}
function name(raw:unknown):string|null{
 if(typeof raw!=='string'||raw.length>120||/[\p{Cc}\p{Cf}]/u.test(raw))return null
 return raw.trim()||null
}
function sprite(raw:unknown):string|undefined{
 if(typeof raw!=='string'||raw.length>6500||!/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(raw))return undefined
 const encoded=raw.slice(22),bytes=Buffer.from(encoded,'base64')
 if(bytes.toString('base64')!==encoded||bytes.length<45||bytes.length>4800||bytes.subarray(0,8).toString('hex')!=='89504e470d0a1a0a'||bytes.readUInt32BE(8)!==13||bytes.toString('ascii',12,16)!=='IHDR'||bytes.readUInt32BE(16)!==24||bytes.readUInt32BE(20)!==24)return undefined
 return raw
}
function count(raw:unknown):number|null{
 if(typeof raw!=='string'||raw.length>32)return null
 const text=raw.trim()
 if(!/^(?:[0-9]+|[0-9]{1,3}(?:\.[0-9]{3})+|[0-9]{1,3}(?:,[0-9]{3})+)$/.test(text))return null
 const n=Number(text.replace(/[.,]/g,''))
 return Number.isSafeInteger(n)&&n>=0?n:null
}
function itemId(raw:unknown):number|undefined{
 if(typeof raw!=='string'||!/^\d{1,12}$/.test(raw))return undefined
 const n=Number(raw);return Number.isSafeInteger(n)&&n>0?n:undefined
}
function categoryOf(raw:unknown):CatalogCategory|undefined{return typeof raw==='string'&&CATALOG_CATEGORIES.includes(raw as CatalogCategory)?raw as CatalogCategory:undefined}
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
  if(!v||typeof v!=='object'||Array.isArray(v)||!['name','quantity'].every(k=>Object.hasOwn(v,k))||Reflect.ownKeys(v).some(k=>typeof k!=='string'||!['name','quantity','sprite','itemId','category'].includes(k)))return null
  const record=v as Record<string,unknown>,label=name(field(record,'name')),quantity=count(field(record,'quantity'))
  const image=sprite(field(record,'sprite')),id=itemId(field(record,'itemId')),category=categoryOf(field(record,'category'))
  return label!==null&&quantity!==null?{name:label,quantity,...(image?{sprite:image}:{}),...(id?{itemId:id}:{}),...(category?{category}:{})}:null
 },true)
}
export function projectCatalog(raw:unknown):VisibleSlice<CatalogRow>{
 return slice(raw,v=>{
  if(!v||typeof v!=='object'||Array.isArray(v)||!['name','gold','kind'].every(k=>Object.hasOwn(v,k))||Reflect.ownKeys(v).some(k=>typeof k!=='string'||!['name','gold','kind','sprite','category','itemId'].includes(k)))return null
  const record=v as Record<string,unknown>
  const label=name(field(record,'name')),gold=count(field(record,'gold')),kind=field(record,'kind'),image=sprite(field(record,'sprite')),category=categoryOf(field(record,'category')),id=itemId(field(record,'itemId'))
  return label!==null&&gold!==null&&gold>0&&(kind==='item'||kind==='species')?{name:label,gold,kind,...(image?{sprite:image}:{}),...(kind==='item'&&category?{category}:{}),...(kind==='item'&&id?{itemId:id}:{})}:null
 },false)
}
export function projectMarket(raw:unknown):VisibleSlice<MarketRow>{
 return slice(raw,v=>{
  if(!exact(v,['name','gold'])&&!exact(v,['name','gold','unit'])&&!exact(v,['name','gold','unit','sprite']))return null
  if(Object.hasOwn(v,'unit')&&field(v,'unit')!==true)return null
  const label=name(field(v,'name')),gold=count(field(v,'gold'))
  const image=sprite(field(v,'sprite'))
  return label!==null&&gold!==null?{name:label,gold,...(field(v,'unit')===true?{unit:true as const}:{}),...(image?{sprite:image}:{})}:null
 },false)
}
