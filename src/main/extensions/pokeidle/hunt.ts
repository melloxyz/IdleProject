import type { HuntActivity,HuntMetric,HuntSnapshot } from '../../../shared/extensions/hunt'
import { projectHud,type HudSnapshot } from './hud'

const keys=['state','elapsed','trainer','trainerRate','pokemon','pokemonRate','profit','profitRate','kills','killsRate','captures','capturesRate'] as const
function exact(value:unknown,fields:readonly string[]):value is Record<string,unknown>{
  return !!value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).length===fields.length&&fields.every(k=>Object.hasOwn(value,k))
}
function field(raw:Record<string,unknown>,key:string):unknown{return Object.getOwnPropertyDescriptor(raw,key)?.value}
function numeric(raw:unknown,signed=false,decimal=false):number|null{
  if(typeof raw!=='string'||raw.length>32)return null
  const v=raw.trim()
  const negative=v.startsWith('-')
  if(negative&&!signed)return null
  const body=negative?v.slice(1):v
  // The documented game uses integer totals, grouped integer rates and
  // a single decimal digit for low capture rates. Never guess abbreviations.
  let n:number
  if(decimal&&/^[0-9][.,][0-9]$/.test(body))n=Number(body.replace(',','.'))
  else{
    if(!/^(?:[0-9]+|[0-9]{1,3}(?:\.[0-9]{3})+|[0-9]{1,3}(?:,[0-9]{3})+)$/.test(body))return null
    n=Number(body.replace(/[.,]/g,''))
    if(!Number.isSafeInteger(n))return null
  }
  return n===0?0:negative?-n:n
}
function rate(raw:unknown,signed=false,decimal=false):number|null{
  if(typeof raw!=='string'||raw.length>34||!raw.endsWith('/h'))return null
  return numeric(raw.slice(0,-2),signed,decimal)
}
function elapsed(raw:unknown):number|null{
  if(typeof raw!=='string'||raw.length>20||!/^(?:[0-9]{1,6}:)?[0-9]{1,2}:[0-9]{2}$/.test(raw))return null
  const parts=raw.split(':').map(Number),sec=parts.pop()!,min=parts.pop()!,hour=parts.pop()??0
  return sec<60&&min<60?hour*3600+min*60+sec:null
}
const emptyMetric=Object.freeze({total:null,perHour:null})
function unavailable(activity:HuntActivity='unknown'):HuntSnapshot{
  return Object.freeze({status:activity==='disconnected'?'stale':'unavailable',activity,elapsedSeconds:null,trainer:emptyMetric,pokemon:emptyMetric,profit:emptyMetric,kills:emptyMetric,captures:emptyMetric})
}
export function projectHunt(raw:unknown):HuntSnapshot{
  if(raw===null)return unavailable()
  if(!exact(raw,keys))throw new Error('invalid-hunt-projection')
  const source=field(raw,'state')
  const activity:HuntActivity=source==='cacando'?'hunting':source==='parado'?'idle':source==='fora'?'outside':source==='caindo'?'disconnected':'unknown'
  if(activity==='disconnected'||activity==='unknown')return unavailable(activity)
  const metric=(key:string,signed=false,decimal=false):HuntMetric=>Object.freeze({total:numeric(field(raw,key),signed),perHour:rate(field(raw,key+'Rate'),signed,decimal)})
  const trainer=metric('trainer'),pokemon=metric('pokemon'),profit=metric('profit',true),kills=metric('kills'),captures=metric('captures',false,true),elapsedSeconds=elapsed(field(raw,'elapsed'))
  const count=[elapsedSeconds,...[trainer,pokemon,profit,kills,captures].flatMap(m=>[m.total,m.perHour])].filter(v=>v!==null).length
  return Object.freeze({status:count===11?'ready':count?'partial':'unavailable',activity,elapsedSeconds,trainer,pokemon,profit,kills,captures})
}
export function projectCompanionSnapshot(raw:unknown):Readonly<HudSnapshot&{hunt:HuntSnapshot}>{
  if(!exact(raw,['hud','hunt']))throw new Error('invalid-companion-projection')
  const hud=projectHud(field(raw,'hud')),hunt=projectHunt(field(raw,'hunt'))
  return Object.freeze(hunt.status==='stale'?{status:'unavailable',level:null,gold:null,xp:null,hunt}:{...hud,hunt})
}
