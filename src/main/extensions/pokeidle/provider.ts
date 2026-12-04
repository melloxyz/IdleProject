import type { WebContents } from 'electron'
import { ProjectedCapabilityBroker, type Authority, type LiveAccount } from '../capabilityBroker'
import { POKEIDLE_ORIGIN, POKEIDLE_EXTENSION, HudReadGate, projectHud } from './hud'
import { projectCompanionSnapshot } from './hunt'
import { AUTOMATIC_MARKET_SOURCE } from './automaticMarket'
import { READ_SPECIES_SPRITE } from './speciesSprite'
import {READ_NATIVE_AUTOMATION,READ_NATIVE_VIP,projectNativeAutomation} from './nativeAutomation'
import { AUTOMATIC_INVENTORY_SOURCE } from './automaticInventory'
import { projectInventory,projectMarket,projectCatalog } from './inventoryMarket'
import type { CompanionHud } from '../../../shared/extensions/companion'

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

const READ_OVERVIEW=String.raw`(() => {
  const base=${READ_COMPANION};
  if(!base)return null;
  const visible=n=>n.checkVisibility({checkOpacity:true,checkVisibilityCSS:true});
  const one=(root,selector)=>{
    if(!root)return null;
    const nodes=root.querySelectorAll(selector);
    return nodes.length===1&&visible(nodes[0])?nodes[0]:null;
  };
  const text=(n,max)=>{
    const value=n?.textContent;
    return typeof value==='string'&&value.length<=max?value:null;
  };
  const grid=one(one(document,'#bolsa-corpo'),'.bolsa-grade:not(.bolsa-lixeira-on)');
  let inventory=null,market=null;
  if(grid){
    const cards=grid.querySelectorAll('.bolsa-card');
    const rows=[];
    for(let i=0;i<Math.min(cards.length,100);i++){
      const card=cards[i];
      if(!visible(card)||card.classList.contains('bolsa-card-cx')||card.classList.contains('skin-card-bolsa'))continue;
      const key=card.getAttribute('data-chave');
      if(typeof key!=='string'||!(/^[bi][0-9]{1,12}$/).test(key))continue;
      rows.push({name:text(one(card,'.mk-nome'),120),quantity:text(one(card,'.bolsa-qtd > b'),32)});
    }
    inventory={rows,empty:cards.length===0&&!!one(grid,'.aviso-modal'),truncated:cards.length>100};
  }
  const list=one(one(document,'#cm-hist-corpo'),'.cm-hist-lista.global');
  if(list){
    const entries=list.querySelectorAll('.cm-hist-linha');
    const rows=[];
    for(let i=0;i<Math.min(entries.length,100);i++){
      const row=entries[i];
      if(!visible(row))continue;
      const item=one(row,'.cm-hist-item'),price=one(row,'.cm-hist-valor .cm-preco:not(.orb) .mk-moeda');
      if(!item||item.querySelector('.cm-hist-orb')||!price||!one(price,'img[alt="ouro"]'))continue;
      // Do not read names of buyer/seller, timestamps, titles or identity attributes.
      let label='';
      for(const child of item.childNodes){if(child.nodeType===3){label+=child.textContent;if(label.length>120)break;}}
      rows.push({name:label.length<=120?label:null,gold:text(price,32)});
    }
    market={rows,empty:false,truncated:entries.length>100};
  }
  return {...base,inventory,market};
})()`

const READ_SPRITE=String.raw`(()=>{
 const one=(root,selector)=>{const nodes=root.querySelectorAll(selector);return nodes.length===1&&nodes[0].checkVisibility({checkOpacity:true,checkVisibilityCSS:true})?nodes[0]:null;};
  // Cache only public raster assets in this isolated world, never account data.
  // Decode the existing game image even if its card is removed during the sweep.
  // No new Image(), fetch, raw URL or arbitrary screenshot crosses the boundary.
  const spriteCache=globalThis.__idleprojectPublicSpriteCache??=new Map();
  // Bounded LRU: evict only completed public images, never duplicate pending decodes.
  const room=key=>{
    if(spriteCache.has(key)||spriteCache.size<256)return true;
    for(const [old,value] of spriteCache){if(typeof value==='string'){spriteCache.delete(old);return true;}}
    return false;
  };
  const asset=src=>{
    try{
      const u=new URL(src,location.href);
      return u.origin===location.origin&&(u.pathname.startsWith('/assets/')||u.pathname.startsWith('/img/'))&&!u.search&&!u.hash&&/\.(png|webp|gif|jpe?g)$/i.test(u.pathname)&&!/\/menu-bolsa\.png$/i.test(u.pathname)?u.href:null;
    }catch{return null;}
  };
  const encode=(img,key)=>{
    if(asset(img.currentSrc)!==key||!img.complete||!img.naturalWidth||!img.naturalHeight||img.naturalWidth>4096||img.naturalHeight>4096)return null;
    const canvas=document.createElement('canvas');canvas.width=canvas.height=24;
    const ctx=canvas.getContext('2d');if(!ctx)return null;
    ctx.imageSmoothingEnabled=false;
    const ratio=Math.min(24/img.naturalWidth,24/img.naturalHeight),w=img.naturalWidth*ratio,h=img.naturalHeight*ratio;
    ctx.drawImage(img,(24-w)/2,(24-h)/2,w,h);
    const data=canvas.toDataURL('image/png');return data.length<=6500?data:null;
  };
  return root=>{
    if(!root)return null;
    try{
      const img=one(root,'img');
      if(!(img instanceof HTMLImageElement))return null;
      const key=asset(img.currentSrc||img.src);
      if(!key||img.complete&&!img.naturalWidth)return null;
      const existing=spriteCache.get(key);
      if(typeof existing==='string'){spriteCache.delete(key);spriteCache.set(key,existing);return existing;}
      const png=encode(img,key);
      if(png){if(room(key)){spriteCache.delete(key);spriteCache.set(key,png);}return png;}
      if(!spriteCache.has(key)&&room(key)){
        const pending={};spriteCache.set(key,pending);
        img.decode().then(()=>{
          if(spriteCache.get(key)!==pending)return;
          try{const data=encode(img,key);if(data)spriteCache.set(key,data);else spriteCache.delete(key);}
          catch{spriteCache.delete(key);}
        },()=>{if(spriteCache.get(key)===pending)spriteCache.delete(key);});
      }
      return null;
    }catch{return null;}
  };
})()`

const READ_CAPTURE=String.raw`(() => {
  const base=${READ_COMPANION};
  if(!base)return null;
  const visible=n=>n.checkVisibility({checkOpacity:true,checkVisibilityCSS:true});
  const one=(root,selector)=>{
    if(!root)return null;
    const nodes=root.querySelectorAll(selector);
    return nodes.length===1&&visible(nodes[0])?nodes[0]:null;
  };
  const text=(n,max)=>{
    const value=n?.textContent;
    return typeof value==='string'&&value.length<=max?value:null;
  };
  const sprite=(${READ_SPRITE});
  const grid=one(one(document,'#bolsa-corpo'),'.bolsa-grade:not(.bolsa-lixeira-on)');
  let inventory=null,market=null;
  if(grid){
    const cards=grid.querySelectorAll('.bolsa-card');
    const rows=[];
    for(let i=0;i<Math.min(cards.length,100);i++){
      const card=cards[i];
      if(!visible(card)||card.classList.contains('bolsa-card-cx')||card.classList.contains('skin-card-bolsa'))continue;
      const key=card.getAttribute('data-chave');
      if(typeof key!=='string'||!(/^[bi][0-9]{1,12}$/).test(key))continue;
      rows.push({name:text(one(card,'.mk-nome'),120),quantity:text(one(card,'.bolsa-qtd > b'),32),sprite:sprite(one(card,'.mk-ico'))});
    }
    inventory={rows,empty:cards.length===0&&!!one(grid,'.aviso-modal'),truncated:cards.length>100};
  }
  const list=one(one(document,'#cm-hist-corpo'),'.cm-hist-lista.global');
  if(list){
    const entries=list.querySelectorAll('.cm-hist-linha');
    const rows=[];
    for(let i=0;i<Math.min(entries.length,100);i++){
      const row=entries[i];
      if(!visible(row))continue;
      const item=one(row,'.cm-hist-item'),price=one(row,'.cm-hist-valor .cm-preco:not(.orb) .mk-moeda');
      if(!item||item.querySelector('.cm-hist-orb')||!price||!one(price,'img[alt="ouro"]'))continue;
      // Do not read names of buyer/seller, timestamps, titles or identity attributes.
      let label='';
      for(const child of item.childNodes){if(child.nodeType===3){label+=child.textContent;if(label.length>120)break;}}
      rows.push({name:label.length<=120?label:null,gold:text(price,32)});
    }
    market={rows,empty:false,truncated:entries.length>100};
  }
  if(!market){
    const panel=one(document,'.cmi-painel');
    const gold=one(panel,'.cmp-switch[data-moeda="gold"]');
    const label=text(one(panel,'.cmp-tit > b'),120);
    if(panel&&gold&&label){
      const entries=panel.querySelectorAll('.cmv-linha:not(.cmv-cx)');
      const rows=[],image=sprite(one(panel,'.cmp-ico'));
      for(let i=0;i<Math.min(entries.length,100);i++){
        const row=entries[i];
        if(!visible(row))continue;
        const price=one(row,'.cmv-preco .cm-preco:not(.orb) .mk-moeda');
        if(!price||!one(price,'img[alt="ouro"]'))continue;
        rows.push({name:label,gold:text(price,32),unit:true,sprite:image});
      }
      market={rows,empty:false,truncated:entries.length>100};
    }
  }
  return {...base,inventory,market};
})()`

const READ_AUTOMATIC=String.raw`(() => {
 const base=${READ_COMPANION};
 if(!base||base.hunt?.state!=='cacando'&&base.hunt?.state!=='parado'&&base.hunt?.state!=='fora')return base;
 const inventory=(${AUTOMATIC_INVENTORY_SOURCE})(()=>(${READ_CAPTURE}));
 return {...base,inventory,market:null};
})()`

const READ_MARKET=String.raw`(async() => {
 const base=${READ_COMPANION};
 if(!base||base.hunt?.state!=='cacando'&&base.hunt?.state!=='parado'&&base.hunt?.state!=='fora')return base;
 const market=await (${AUTOMATIC_MARKET_SOURCE})(()=>(${READ_CAPTURE}));
 return {...base,inventory:null,market};
})()`

const READ_CATALOG=String.raw`(root)=>{
 const one=(root,s)=>{const a=root.querySelectorAll(s);return a.length===1&&a[0].checkVisibility({checkOpacity:true,checkVisibilityCSS:true})?a[0]:null;};
 const box=root.closest('.modal-caixa[data-modal="community"]');
 if(!box||box.querySelector('#cm-meus.on,#cm-favoritos.on,#cm-favoritos-atalho.on'))return null;
 const itemMode=root.classList.contains('cm-lista-itens');
 const table=itemMode?one(root,'.cmi-tabela'):root;
 if(!table)return null;
 const entries=table.querySelectorAll(itemMode?'.cmi-linha:not(.sem)':'.cm-card-especie:not(.cm-fechado)');
 const sprite=(${READ_SPRITE});
 const speciesSprite=(${READ_SPECIES_SPRITE});
 const categories=box.querySelectorAll('.cm-filtro.on[data-cat]');
 const category=itemMode&&categories.length===1?categories[0].getAttribute('data-cat'):null;
 const rows=[];
 for(let i=0;i<Math.min(entries.length,100);i++){
  const row=entries[i];
  if(!row.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}))continue;
  const label=one(row,itemMode?'.cmi-nome > b':'.cm-nome-txt');
  const prices=row.querySelectorAll(itemMode?'.cmi-precos .cmi-de:not(.nada) .cm-preco:not(.orb) .mk-moeda':'.cm-rodape .cm-fav-item-preco:not(.nada) .cm-preco:not(.orb) .mk-moeda');
  if(!label||prices.length!==1||!one(prices[0],'img[alt="ouro"]'))continue;
  const price=prices[0],exact=price.closest('.cm-preco')?.getAttribute('title')??price.textContent;
  if(typeof exact!=='string'||exact.length>32||typeof label.textContent!=='string'||label.textContent.length>120)continue;
  rows.push({name:label.textContent,gold:exact,kind:itemMode?'item':'species',category,itemId:itemMode?row.getAttribute('data-item'):null,sprite:itemMode?sprite(one(row,'.cmi-ico')):speciesSprite(one(row,'.cm-arte'))});
 }
 return {rows,empty:false,truncated:entries.length>100};
}`
export const READ_MARKET_CATALOG=String.raw`(async()=>{
 const base=${READ_COMPANION};
 if(!base||base.hunt?.state!=='cacando'&&base.hunt?.state!=='parado'&&base.hunt?.state!=='fora')return base;
 const result=await (${AUTOMATIC_MARKET_SOURCE})(()=>(${READ_CAPTURE}),${READ_CATALOG});
 return {...base,inventory:null,market:result?.market??null,catalog:result?.catalog??null};
})()`

function projectBaseDashboard(raw:unknown):CompanionHud{
  if(raw&&typeof raw==='object'&&!Array.isArray(raw)&&(Object.keys(raw).length===4||Object.keys(raw).length===5&&Object.hasOwn(raw,'catalog'))&&['hud','hunt','inventory','market'].every(k=>Object.hasOwn(raw,k))){
    const field=(key:string)=>Object.getOwnPropertyDescriptor(raw,key)?.value
    const hud=projectCompanionSnapshot({hud:field('hud'),hunt:field('hunt')})
    return Object.freeze({...hud,inventory:projectInventory(hud.hunt.status==='stale'?null:field('inventory')),market:projectMarket(hud.hunt.status==='stale'?null:field('market')),...(Object.hasOwn(raw,'catalog')?{catalog:projectCatalog(hud.hunt.status==='stale'?null:field('catalog'))}:{})})
  }
  return projectCompanionSnapshot(raw)
}

function projectDashboard(raw:unknown):CompanionHud{
 if(raw&&typeof raw==='object'&&!Array.isArray(raw)&&(Object.keys(raw).length===2||Object.keys(raw).length===3&&Object.hasOwn(raw,'automationVip'))&&Object.hasOwn(raw,'snapshot')&&Object.hasOwn(raw,'automation')){
  const hud=projectBaseDashboard(Object.getOwnPropertyDescriptor(raw,'snapshot')?.value)
  const automation=hud.status==='unavailable'||hud.hunt.status==='stale'||hud.hunt.status==='unavailable'?null:projectNativeAutomation(Object.getOwnPropertyDescriptor(raw,'automation')?.value)
  return Object.freeze({...hud,automation,...(Object.hasOwn(raw,'automationVip')?{automationVip:automation&&Object.getOwnPropertyDescriptor(raw,'automationVip')?.value===true?true as const:null}:{})})
 }
 return projectBaseDashboard(raw)
}

// Main-owned account/view bindings and explicit scoped authority are required.
// Never accept a renderer-provided reference or arbitrary source.
type AuthorityResolver=(id:string,account:string)=>Authority|null
type LiveResolver=(account:string)=>LiveAccount|null
type ViewResolver=(account:string)=>Binding|null
function createBroker<T>(authority:AuthorityResolver,live:LiveResolver,resolve:ViewResolver,code:string|((account:string)=>string),projection:(value:unknown)=>T) {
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
        const value=await b.contents.executeJavaScriptInIsolatedWorld(1001,[{code:typeof code==='string'?code:code(target.accountId)}],false)
        const current=check(target.accountId,target.generation)
        if(current.contents!==b.contents||signal.aborted)throw new Error('hud-source-unavailable')
        return value
      })
    },projection)
}
export function createPokeIdleHudBroker(authority:AuthorityResolver,live:LiveResolver,resolve:ViewResolver){
  return createBroker(authority,live,resolve,READ_HUD,projectHud)
}
export function createPokeIdleCompanionBroker(authority:AuthorityResolver,live:LiveResolver,resolve:ViewResolver,overview:()=>1|2|3|4|5|6=()=>1,automation:()=>0|7|8=()=>0){
  return createBroker(authority,live,resolve,()=>{const version=overview();const source=version===6?READ_MARKET_CATALOG:version===5?READ_MARKET:version===4?READ_AUTOMATIC:version===3?READ_CAPTURE:version===2?READ_OVERVIEW:READ_COMPANION;const scope=automation();return scope?`(async()=>({snapshot:await (${source}),automation:${READ_NATIVE_AUTOMATION}${scope===8?',automationVip:'+READ_NATIVE_VIP:''}}))()`:source},projectDashboard)
}
