import type { MarketSnapshot,CatalogSnapshot } from '../../../shared/extensions/inventoryMarket'
export const MARKET_SCAN_INTERVAL=60000
const TTL=120000
type Binding=Readonly<{accountId:string;generation:number;digest:string;revision:number}>
function same(a:Binding|null,b:Binding):boolean{return !!a&&a.accountId===b.accountId&&a.generation===b.generation&&a.digest===b.digest&&a.revision===b.revision}
export class AutomaticMarketCache{
 private binding:Binding|null=null
 private next=0
 private sample:{market:MarketSnapshot;catalog?:CatalogSnapshot;at:number}|null=null
 clear(){this.binding=null;this.next=0;this.sample=null}
 begin(binding:Binding,now:number){
  if(!Number.isFinite(now)||now<0)return false
  if(!same(this.binding,binding)){this.clear();this.binding=Object.freeze({...binding})}
  if(now<this.next)return false
  this.next=now+MARKET_SCAN_INTERVAL
  return true
 }
 accept(binding:Binding,market:MarketSnapshot,now:number,catalog?:CatalogSnapshot){
  if(!same(this.binding,binding))return
  this.sample=(market.status==='unavailable'&&(!catalog||catalog.status==='unavailable'))||!Number.isFinite(now)?null:{market,at:now,...(catalog?{catalog}:{})}
 }
 get(binding:Binding,now:number){
  const s=this.sample
  if(!same(this.binding,binding)||!s||!Number.isFinite(now)||now<s.at||now-s.at>=TTL)return null
  return {market:s.market,...(s.catalog?{catalog:s.catalog}:{}),ageSeconds:Math.floor((now-s.at)/1000)}
 }
}
// Fixed official read-only UI flow; never touches listing, payment or trade controls.
// A freshly created history sheet is required. Never read preexisting history.
export const AUTOMATIC_MARKET_SOURCE=String.raw`async(readHistory,readCatalog)=>{
 const unique=(root,selector)=>{const nodes=root.querySelectorAll(selector);return nodes.length===1?nodes[0]:null;};
 const visible=n=>!!n&&n.checkVisibility({checkOpacity:true,checkVisibilityCSS:true});
 const button=(root,selector)=>{const n=unique(root,selector);return n instanceof HTMLButtonElement&&visible(n)&&!n.matches(':disabled,[aria-disabled="true"]')?n:null;};
 const modal=unique(document,'#modal');
 const opener=button(document,'.menu-topo button[data-modal="community"]');
 if(location.origin!=='https://pokeidle.io'||location.pathname!=='/app'||window.top!==window||!document.documentElement.classList.contains('modo-economia')||!modal||!modal.classList.contains('hidden')||visible(modal)||!opener||document.querySelector('.cm-folha'))return null;
 let box=null,sheet=null,host=null,interrupted=false,result=null,catalog=null;
 const interrupt=event=>{if(event.isTrusted)interrupted=true;};
 document.addEventListener('pointerdown',interrupt,true);document.addEventListener('keydown',interrupt,true);
 const ownsModal=()=>!!box&&box.isConnected&&unique(modal,'.modal-caixa[data-modal="community"]')===box&&visible(modal);
 const ownsSheet=()=>ownsModal()&&!!sheet&&sheet.isConnected&&unique(document,'.cm-folha')===sheet&&!!host&&unique(sheet,'#cm-hist-corpo.cm-hist-global')===host;
 try{
  opener.click();
  box=unique(modal,'.modal-caixa[data-modal="community"]');
  if(!ownsModal())return null;
  const catalogHost=readCatalog?unique(box,'#cm-lista'):null;
  const originalRows=catalogHost?new Set(catalogHost.querySelectorAll('.cmi-linha,.cm-card-especie')):null;
  const catalogReady=()=>!!catalogHost&&!!originalRows&&catalogHost.isConnected&&unique(box,'#cm-lista')===catalogHost&&[...catalogHost.querySelectorAll('.cmi-linha,.cm-card-especie')].some(row=>!originalRows.has(row));
  const history=button(box,'#cm-historico-global');
  if(!history)return null;
  history.click();
  sheet=unique(document,'.cm-folha');
  host=sheet&&unique(sheet,'#cm-hist-corpo.cm-hist-global');
  if(!ownsSheet())return null;
  const deadline=performance.now()+900;
  const ready=()=>!interrupted&&ownsSheet()&&!!unique(host,'.cm-hist-lista.global');
  const done=()=>ready()&&(!readCatalog||catalogReady());
  if(!done())await new Promise(resolve=>{
   let timer;const observer=new MutationObserver(()=>{if(done()||interrupted||!ownsSheet())finish();});
   function finish(){observer.disconnect();clearTimeout(timer);resolve();}
   observer.observe(box,{childList:true,subtree:true});
   timer=setTimeout(finish,900);
   if(done())finish();
  });
  if(interrupted||!ownsSheet())return null;
  if(ready())result=readHistory()?.market??null;
  if(catalogReady()){
   catalog=readCatalog(catalogHost);
   // The native grouped species canvas is painted asynchronously after rows arrive.
   // Re-read only this same public surface within the original observation budget.
   while(catalog?.rows.some(row=>row.kind==='species'&&!row.sprite)&&performance.now()+50<deadline){
    await new Promise(resolve=>setTimeout(resolve,50));
    if(interrupted||!ownsSheet())return null;
    if(!catalogReady()){catalog=null;break;}
    catalog=readCatalog(catalogHost);
   }
  }
 }finally{
  document.removeEventListener('pointerdown',interrupt,true);document.removeEventListener('keydown',interrupt,true);
  if(!interrupted&&ownsSheet())button(sheet,'.cm-fechar')?.click();
  if(!interrupted&&ownsModal()&&!document.querySelector('.cm-folha'))button(modal,'#modal-fechar')?.click();
 }
 return !interrupted&&modal.classList.contains('hidden')&&!visible(modal)&&!document.querySelector('.cm-folha')?(readCatalog?{market:result,catalog}:result):null;
}`
