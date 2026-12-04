import type { WebContents } from 'electron'
import { ProjectedCapabilityBroker, type Authority, type LiveAccount } from '../capabilityBroker'
import { POKEIDLE_ORIGIN, POKEIDLE_EXTENSION, HudReadGate, projectHud } from './hud'
import { projectCompanionSnapshot } from './hunt'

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

const READ_COMPANION=String.raw`(() => {
  const hud=${READ_HUD};
  if (!hud) return null;
  const visible=n=>n.checkVisibility({checkOpacity:true,checkVisibilityCSS:true});
  const one=(root,selector)=>{
    const nodes=root.querySelectorAll(selector);
    return nodes.length===1&&visible(nodes[0])?nodes[0]:null;
  };
  const board=document.documentElement.classList.contains('modo-economia')?one(document,'#eco-placar'):null;
  if(!board)return {hud,hunt:null};
  const read=(root,selector,max)=>{
    if(!root)return null;
    const n=one(root,selector);
    const text=n?.textContent;
    return typeof text==='string'&&text.length<=max?text:null;
  };
  const state=one(board,'.eco-luz')?.getAttribute('data-estado');
  const metric=id=>one(board,'[data-kpi="'+id+'"]');
  const total=id=>read(metric(id),'.eco-kpi-v',32);
  const rate=id=>read(metric(id),'.eco-kpi-h',34);
  return {hud,hunt:{
    state:typeof state==='string'&&state.length<=16?state:null,
    elapsed:read(board,'.eco-tempo',20),
    trainer:total('xpTreinador'),trainerRate:rate('xpTreinador'),
    pokemon:total('xpPokemon'),pokemonRate:rate('xpPokemon'),
    profit:total('lucro'),profitRate:rate('lucro'),
    kills:total('abates'),killsRate:rate('abates'),
    captures:total('capturas'),capturesRate:rate('capturas')
  }};
})()`

// Only wired in synthetic verification. A future production owner must supply
// verified main-owned account/view bindings; never accept a renderer reference.
type AuthorityResolver=(id:string,account:string)=>Authority|null
type LiveResolver=(account:string)=>LiveAccount|null
type ViewResolver=(account:string)=>Binding|null
function createBroker<T>(authority:AuthorityResolver,live:LiveResolver,resolve:ViewResolver,code:string,projection:(value:unknown)=>T) {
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
        const value=await b.contents.executeJavaScriptInIsolatedWorld(1001,[{code}],false)
        const current=check(target.accountId,target.generation)
        if(current.contents!==b.contents||signal.aborted)throw new Error('hud-source-unavailable')
        return value
      })
    },projection)
}
export function createPokeIdleHudBroker(authority:AuthorityResolver,live:LiveResolver,resolve:ViewResolver){
  return createBroker(authority,live,resolve,READ_HUD,projectHud)
}
export function createPokeIdleCompanionBroker(authority:AuthorityResolver,live:LiveResolver,resolve:ViewResolver){
  return createBroker(authority,live,resolve,READ_COMPANION,projectCompanionSnapshot)
}
