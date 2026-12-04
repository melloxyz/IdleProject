import type { WebContents } from 'electron'
import { economyDefaultAction,economyPageEligible } from './economyPolicy'

// Compiled, fixed isolated-world operation. The game itself handles the official
// UI shortcut and preference; we never access storage, protocol or credentials.
const APPLY=String.raw`(() => {
  if (location.origin !== 'https://pokeidle.io' || location.pathname !== '/app' || window.top !== window) return 'wait';
  const marker='__idleprojectEconomyDefaultApplied';
  const visible=node=>node instanceof HTMLElement&&node.checkVisibility({checkOpacity:true,checkVisibilityCSS:true});
  const active=document.documentElement.classList.contains('modo-economia');
  const level=document.querySelectorAll('#tr-level');
  const ready=level.length===1&&visible(level[0])&&/^[1-9][0-9]{0,6}$/.test((level[0].textContent||'').trim());
  const controls=[...document.querySelectorAll('#hunt-eco,#arena-eco')].filter(n=>n instanceof HTMLButtonElement&&!n.disabled&&visible(n));
  const decision=(${economyDefaultAction.toString()})({applied:globalThis[marker]===true,active,ready,available:controls.length});
  if(decision==='done'){globalThis[marker]=true;return 'done'}
  if(decision==='enable'){globalThis[marker]=true;controls[0].click();return 'done'}
  return 'wait';
})()`

// One bounded bootstrap per document; no continuous forced toggling. Lifecycle
// owns cancellation, and the isolated-world marker survives same-document nav.
export class EconomyDefaults {
  private readonly pending=new WeakMap<WebContents,{cancelled:boolean;timer?:ReturnType<typeof setTimeout>}>()
  cancel(contents:WebContents):void{
    const job=this.pending.get(contents)
    if(job){job.cancelled=true;clearTimeout(job.timer);this.pending.delete(contents)}
  }
  start(contents:WebContents,eligible:()=>boolean):void{
    if(this.pending.has(contents))return
    const job:{cancelled:boolean;timer?:ReturnType<typeof setTimeout>}={cancelled:false}
    this.pending.set(contents,job)
    const current=()=>!job.cancelled&&!contents.isDestroyed()&&!contents.isCrashed()&&eligible()&&economyPageEligible(contents.getURL())
    let attempts=0
    const finish=()=>{if(this.pending.get(contents)===job)this.cancel(contents)}
    const tick=async()=>{
      if(!current()||attempts++>=30){finish();return}
      try{
        if(!contents.isLoadingMainFrame()){
          const result:unknown=await contents.executeJavaScriptInIsolatedWorld(1002,[{code:APPLY}],false)
          if(!current()||result==='done'){finish();return}
        }
      }catch{finish();return}
      if(current())job.timer=setTimeout(()=>void tick(),2000)
      else finish()
    }
    job.timer=setTimeout(()=>void tick(),500)
  }
}
