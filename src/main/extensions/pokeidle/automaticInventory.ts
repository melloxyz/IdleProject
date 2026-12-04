import type { InventorySnapshot } from '../../../shared/extensions/inventoryMarket'
export const INVENTORY_SCAN_INTERVAL=15000
const TTL=30000
type Binding=Readonly<{accountId:string;generation:number;digest:string;revision:number}>
function same(a:Binding|null,b:Binding):boolean{return !!a&&a.accountId===b.accountId&&a.generation===b.generation&&a.digest===b.digest&&a.revision===b.revision}
export class AutomaticInventoryCache{
 private binding:Binding|null=null
 private next=0
 private sample:{inventory:InventorySnapshot;at:number}|null=null
 clear(){this.binding=null;this.next=0;this.sample=null}
 begin(binding:Binding,now:number){
  if(!Number.isFinite(now)||now<0)return false
  if(!same(this.binding,binding)){this.clear();this.binding=Object.freeze({...binding})}
  if(now<this.next)return false
  this.next=now+INVENTORY_SCAN_INTERVAL
  return true
 }
 accept(binding:Binding,inventory:InventorySnapshot,now:number){
  if(!same(this.binding,binding))return
  this.sample=inventory.status==='unavailable'||!Number.isFinite(now)?null:{inventory,at:now}
 }
 get(binding:Binding,now:number){
  const s=this.sample
  if(!same(this.binding,binding)||!s||!Number.isFinite(now)||now<s.at||now-s.at>=TTL)return null
  return {inventory:s.inventory,ageSeconds:Math.floor((now-s.at)/1000)}
 }
}

// Only the fixed official UI controls for read-only inventory categories.
// One synchronous sweep; no arbitrary selectors or clicks supplied by packages.
// Do not enter functional/economic categories, click item cards or change scene.
export const AUTOMATIC_INVENTORY_SOURCE=String.raw`(readCategory)=>{
 const unique=(root,selector)=>{const nodes=root.querySelectorAll(selector);return nodes.length===1?nodes[0]:null;};
 const visible=n=>!!n&&n.checkVisibility({checkOpacity:true,checkVisibilityCSS:true});
 const button=(root,selector)=>{
  const node=unique(root,selector);
  return node instanceof HTMLElement&&visible(node)&&!node.matches(':disabled,[aria-disabled="true"]')?node:null;
 };
 const modal=unique(document,'#modal');
 const opener=button(document,'#btn-bolsa');
 if(location.origin!=='https://pokeidle.io'||location.pathname!=='/app'||window.top!==window||!document.documentElement.classList.contains('modo-economia')||!modal||!modal.classList.contains('hidden')||visible(modal)||!opener)return null;
 const owned=()=>!modal.classList.contains('hidden')&&visible(modal)&&!!unique(modal,'.modal-caixa[data-modal="bolsa"]');
 const host=()=>owned()?unique(modal,'#bolsa-corpo'):null;
 const hub=()=>{const h=host();return h&&h.getAttribute('data-bolso')===''&&unique(h,'.mochila-bolsos')?h:null;};
 const rows=[],seen=new Set();
 let partial=false,opened=false,result=null;
 const start=performance.now();
 try{
  opener.click();opened=owned();
  if(!opened||!hub())return null;
  for(const category of ['treinador','raros','pedras','outros']){
   if(performance.now()-start>700||rows.length>=100){partial=true;break;}
   const h=hub();if(!h)return null;
   const control=button(h,'.mochila-bolso[data-aba="'+category+'"]');
   if(!control){if(category!=='outros')partial=true;continue;}
   control.click();
   const current=host();
   if(!current||current.getAttribute('data-bolso')!==category)return null;
   const grid=unique(current,'.bolsa-grade:not(.bolsa-lixeira-on)');
   if(!visible(grid))return null;
   const slice=readCategory()?.inventory;
   if(!slice)return null;
   const cards=[...grid.querySelectorAll('.bolsa-card')].slice(0,100).filter(card=>visible(card)&&!card.classList.contains('bolsa-card-cx')&&!card.classList.contains('skin-card-bolsa')&&/^[bi][0-9]{1,12}$/.test(card.getAttribute('data-chave')??''));
   if(cards.length!==slice.rows.length)return null;
   partial ||= slice.truncated||(!slice.rows.length&&!slice.empty);
   for(let i=0;i<cards.length;i++){
    const id=cards[i].getAttribute('data-chave');
    if(seen.has(id)){partial=true;continue;}
    seen.add(id);
    if(rows.length>=100){partial=true;break;}
    const row=slice.rows[i];
    const image=cards[i].querySelector('.mk-ico img');
    if(image&&/\/menu-bolsa\.png$/i.test(image.currentSrc))row.sprite=null;
    if(id.startsWith('i'))row.itemId=id.slice(1);
    row.category=({treinador:'trainer',raros:'rare',pedras:'stone',outros:'other'})[category];
    rows.push(row);
   }
   const back=button(modal,'#modal-voltar');
   if(!back)return null;
   back.click();
   if(!hub())return null;
  }
  result={rows,empty:rows.length===0&&!partial,truncated:partial};
 }finally{
  if(opened&&owned()){
   const close=button(modal,'#modal-fechar');
   if(close)close.click();
  }
 }
 return modal.classList.contains('hidden')&&!visible(modal)?result:null;
}`
