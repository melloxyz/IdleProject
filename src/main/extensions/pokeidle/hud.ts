export const POKEIDLE_ORIGIN='https://pokeidle.io'
export const POKEIDLE_EXTENSION='idleproject.pokeidle'
export type HudSnapshot=Readonly<{status:'ready'|'partial'|'unavailable';level:number|null;gold:number|null;xp:Readonly<{current:number;required:number}>|null}>
function integer(input:unknown,max=Number.MAX_SAFE_INTEGER):number|null{
  if(typeof input!=='string'||input.length>32)return null
  const text=input.trim()
  if(!/^(?:[0-9]+|[0-9]{1,3}(?:\.[0-9]{3})+|[0-9]{1,3}(?:,[0-9]{3})+)$/.test(text))return null
  const value=Number(text.replace(/[.,]/g,''))
  return Number.isSafeInteger(value)&&value>=0&&value<=max?value:null
}
export function projectHud(raw:unknown):HudSnapshot{
  if(!raw||typeof raw!=='object'||Array.isArray(raw)||Object.keys(raw).length!==3||
    !['level','gold','xp'].every(k=>Object.hasOwn(raw,k)))throw new Error('invalid-hud-projection')
  const field=(key:string)=>Object.getOwnPropertyDescriptor(raw,key)?.value
  const l=integer(field('level'),1_000_000),level=l===0?null:l
  const gold=integer(field('gold'))
  const value=field('xp')
  let xp:HudSnapshot['xp']=null
  if(typeof value==='string'&&value.length<=65){
    const parts=value.trim().replace(/\s+xp$/i,'').split('/')
    if(parts.length===2){
      const current=integer(parts[0]),required=integer(parts[1])
      if(current!==null&&required!==null&&required>0&&current<=required)xp=Object.freeze({current,required})
    }
  }
  const count=Number(level!==null)+Number(gold!==null)+Number(xp!==null)
  return Object.freeze({status:count===3?'ready':count?'partial':'unavailable',level,gold,xp})
}
// A trusted source object (a WebContents in the fixture) owns the rate limit.
// Never free an in-flight slot before its actual operation settles, even on timeout.
export class HudReadGate {
  private readonly state=new WeakMap<object,{next:number;busy:boolean}>()
  constructor(private readonly clock:()=>number=()=>performance.now()){}
  async read(source:object,signal:AbortSignal,read:()=>Promise<unknown>):Promise<unknown>{
    const now=this.clock(),previous=this.state.get(source)
    if(signal.aborted||previous?.busy||(previous&&now<previous.next))throw new Error('hud-read-unavailable')
    const state={next:now+1000,busy:true}
    this.state.set(source,state)
    try{
      const result=await read()
      if(signal.aborted)throw new Error('hud-read-unavailable')
      return result
    }finally{state.busy=false}
  }
}
