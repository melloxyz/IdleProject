// Internal, source-neutral read-only projection. Deliberately not wired to IPC,
// game traffic or a production provider until a supported source is validated.
const MAX_ENTRIES=4096
const VIP_KEYS=['captureUntilCaught','continuousCapture','autoPotion','autoRevive','returnToHunt'] as const
type VipKey=typeof VIP_KEYS[number]
type Source=Readonly<{accountId:string;generation:number}>
type Quantity=Readonly<{id:number;quantity:number}>
type Overview=Readonly<{items:readonly Quantity[]|null;balls:readonly Quantity[]|null;vip:Readonly<Partial<Record<VipKey,boolean>>>|null}>
type Patch={-readonly [K in keyof Overview]?:Overview[K]}
function record(v:unknown):v is Record<string,unknown>{
 if(!v||typeof v!=='object'||Array.isArray(v))return false
 const proto=Object.getPrototypeOf(v)
 return proto===null||proto===Object.prototype
}
function fields(v:Record<string,unknown>,max:number):string[]|null{
 const keys=Reflect.ownKeys(v)
 if(keys.length>max||keys.some(k=>typeof k!=='string'||!Object.hasOwn(Object.getOwnPropertyDescriptor(v,k)??{},'value')))return null
 return keys as string[]
}
function value(v:Record<string,unknown>,k:string):unknown{return Object.getOwnPropertyDescriptor(v,k)?.value}
function counts(raw:unknown):readonly Quantity[]|null{
 if(!record(raw))return null
 const keys=fields(raw,MAX_ENTRIES)
 if(!keys)return null
 const rows:Quantity[]=[]
 for(const key of keys){
  const id=Number(key),quantity=value(raw,key)
  if(!/^[1-9][0-9]{0,15}$/.test(key)||!Number.isSafeInteger(id)||String(id)!==key||typeof quantity!=='number'||!Number.isSafeInteger(quantity)||quantity<0)return null
  if(quantity>0)rows.push(Object.freeze({id,quantity}))
 }
 return Object.freeze(rows.sort((a,b)=>a.id-b.id))
}
function vip(raw:unknown):Overview['vip']{
 if(!record(raw))return null
 const keys=fields(raw,VIP_KEYS.length)
 if(!keys)return null
 const out:Partial<Record<VipKey,boolean>>={}
 for(const key of keys){
  const v=value(raw,key)
  if(!VIP_KEYS.includes(key as VipKey)||typeof v!=='boolean')return null
  out[key as VipKey]=v
 }
 return Object.freeze(out)
}
function project(raw:unknown):Patch|null{
 if(!record(raw))return null
 const keys=fields(raw,3)
 if(!keys)return null
 const out:Patch={}
 for(const k of keys){
  if(k==='items'||k==='balls'){
   const parsed=counts(value(raw,k));if(parsed===null)return null
   out[k]=parsed
  }else if(k==='vip'){
   const parsed=vip(value(raw,k));if(parsed===null)return null
   out.vip=parsed
  }else return null
 }
 return out
}
export class AccountOverviewState{
 private readonly source:Source
 private last=0
 private snapshot:Overview|null=null
 constructor(source:Source){
  if(!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(source.accountId)||!Number.isSafeInteger(source.generation)||source.generation<1)throw new Error('Invalid source')
  this.source=Object.freeze({...source})
 }
 current():Overview|null{return this.snapshot}
 // A fresh full snapshot may repair a sequence gap. The future source owner
 // must discard the instance entirely on revocation or generation change.
 reset():void{this.snapshot=null}
 apply(source:Source,sequence:number,kind:'snapshot'|'delta',raw:unknown):boolean{
  if(source.accountId!==this.source.accountId||source.generation!==this.source.generation||!Number.isSafeInteger(sequence)||sequence<=this.last||(kind!=='snapshot'&&kind!=='delta'))return false
  if(kind==='delta'&&(!this.snapshot||sequence!==this.last+1)){
   this.last=sequence;this.reset();return false
  }
  this.last=sequence
  let patch:Patch|null=null
  try{patch=project(raw)}catch{/* reject malformed non-JSON values */}
  if(!patch){this.reset();return false}
  const previous=kind==='snapshot'?null:this.snapshot
  this.snapshot=Object.freeze({items:patch.items??previous?.items??null,balls:patch.balls??previous?.balls??null,vip:patch.vip??previous?.vip??null})
  return true
 }
}
