import { companionEligible } from '../../../shared/extensions/companion'
export function economyPageEligible(url:string):boolean{
  try{return companionEligible(url)&&new URL(url).pathname==='/app'}catch{return false}
}
export type EconomyProbe={applied:boolean;active:boolean;ready:boolean;available:number}
export function economyDefaultAction(p:EconomyProbe):'done'|'enable'|'wait'{
  if(p.applied||p.active)return 'done'
  return p.ready&&p.available===1?'enable':'wait'
}
