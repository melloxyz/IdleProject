import type { WebContents } from 'electron'
import { ProjectedCapabilityBroker, type Authority, type LiveAccount } from '../capabilityBroker'
import { POKEIDLE_ORIGIN, POKEIDLE_EXTENSION, HudReadGate, projectHud } from './hud'

type Binding=Readonly<{contents:WebContents; generation:number}>
// Fixed source compiled into the trusted main module. No selector, script or URL
// can be supplied by a package or IPC. Run in an isolated JS world, not game JS.
const READ_HUD=String.raw`(() => {
  if (location.origin !== 'https://pokeidle.io' || location.pathname !== '/app' || window.top !== window) return null;
  const read = (id, max) => {
    const nodes = document.querySelectorAll('#' + id);
    if (nodes.length !== 1) return null;
    const node = nodes[0];
    if (!node.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})) return null;
    const text = node.textContent;
    return typeof text === 'string' && text.length <= max ? text : null;
  };
  return {level:read('tr-level',32),gold:read('tr-gold',32),xp:read('tr-xp-txt',65)};
})()`

// Only wired in synthetic verification. A future production owner must supply
// verified main-owned account/view bindings; never accept a renderer reference.
export function createPokeIdleHudBroker(authority:(id:string,account:string)=>Authority|null,
  live:(account:string)=>LiveAccount|null, resolve:(account:string)=>Binding|null) {
  const gate=new HudReadGate()
  const check=(account:string,generation:number):Binding=>{
    const b=resolve(account), l=live(account)
    if(!b||!l||b.generation!==generation||l.generation!==generation||l.origin!==POKEIDLE_ORIGIN||
      b.contents.isDestroyed()||b.contents.isCrashed()||b.contents.isLoadingMainFrame())throw new Error('hud-source-unavailable')
    const url=new URL(b.contents.getURL())
    if(url.origin!==POKEIDLE_ORIGIN||url.pathname!=='/app'||url.username||url.password)throw new Error('hud-source-unavailable')
    return b
  }
  return new ProjectedCapabilityBroker((id,account)=>id===POKEIDLE_EXTENSION?authority(id,account):null,
    account=>{const value=live(account);return value?.origin===POKEIDLE_ORIGIN?value:null},
    async(target,signal)=>{
      const b=check(target.accountId,target.generation)
      return gate.read(b.contents,signal,async()=>{
        const value=await b.contents.executeJavaScriptInIsolatedWorld(1001,[{code:READ_HUD}],false)
        const current=check(target.accountId,target.generation)
        if(current.contents!==b.contents||signal.aborted)throw new Error('hud-source-unavailable')
        return value
      })
    },projectHud)
}
