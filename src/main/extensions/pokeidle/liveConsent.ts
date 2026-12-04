import type { Account } from '../../../shared/types'
import { companionEligible } from '../../../shared/extensions/companion'
export function eligibleLiveAccount(account:Pick<Account,'id'|'tabId'|'homeUrl'|'status'|'poppedOut'>|undefined,activeTab:string|null,url:string):boolean{
  try{return !!account&&account.tabId===activeTab&&account.status==='running'&&!account.poppedOut&&companionEligible(account.homeUrl)&&companionEligible(url)&&new URL(url).pathname==='/app'}catch{return false}
}
export class PanelConsent{
  private selected:string|null=null
  private revision=0
  private grant:{source:object;generation:number;revision:number}|null=null
  open(id:string):number{this.reset();this.selected=id;return this.revision}
  current(id:string):number|null{return this.selected===id?this.revision:null}
  allow(id:string,revision:number,source:object,generation:number):boolean{
    if(this.current(id)!==revision||!Number.isSafeInteger(generation)||generation<=0)return false
    this.grant={source,generation,revision};return true
  }
  authority(id:string,source:object,generation:number):number|null{
    return this.selected===id&&this.grant?.source===source&&this.grant.generation===generation&&this.grant.revision===this.revision?this.revision:null
  }
  invalidate(id:string):void{if(this.selected===id){this.grant=null;this.revision++}}
  close(id:string):void{if(this.selected===id)this.reset()}
  reset():void{this.selected=null;this.grant=null;this.revision++}
}
