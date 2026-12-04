// PC4.4 source gate. Fixed read-only native DOM observation; not an IPC or
// game-write provider. A checked box is not proof of a server acknowledgement.
import {NATIVE_AUTOMATION_KEYS,type NativeAutomationKey,type NativeAutomation} from '../../../shared/extensions/nativeAutomation'
export type {NativeAutomation,NativeAutomationKey} from '../../../shared/extensions/nativeAutomation'
export type NativeAutomationPatch=Readonly<Partial<NativeAutomation>>
export const READ_NATIVE_AUTOMATION=String.raw`(()=>{
 if(location.origin!=='https://pokeidle.io'||location.pathname!=='/app'||window.top!==window)return null;
 const panels=document.querySelectorAll('#p-auto');
 const visible=n=>n.checkVisibility({checkOpacity:true,checkVisibilityCSS:true});
 if(panels.length!==1||!visible(panels[0]))return null;
 const panel=panels[0];
 const controls={captureUntilCaught:'#auto-ball-captura',continuousCapture:'#auto-ball-sem-parar',autoRevive:'#auto-revive',autoPotion:'#auto-potion',returnToHunt:'#auto-voltar-hunt'};
 const out={};
 for(const [key,selector] of Object.entries(controls)){
  const nodes=panel.querySelectorAll(selector),node=nodes[0];
  if(nodes.length!==1||!(node instanceof HTMLInputElement)||node.type!=='checkbox'||!visible(node)||typeof node.checked!=='boolean')return null;
  out[key]=node.checked;
 }
 return out;
})()`
export function projectNativeAutomation(raw:unknown):NativeAutomation|null{
 if(!raw||typeof raw!=='object'||Array.isArray(raw))return null
 const keys=Reflect.ownKeys(raw)
 if(keys.length!==NATIVE_AUTOMATION_KEYS.length||keys.some(k=>typeof k!=='string'||!NATIVE_AUTOMATION_KEYS.includes(k as NativeAutomationKey)))return null
 const out={} as Record<NativeAutomationKey,boolean>
 for(const k of NATIVE_AUTOMATION_KEYS){
  const descriptor=Object.getOwnPropertyDescriptor(raw,k)
  if(!descriptor||typeof descriptor.value!=='boolean')return null
  out[k]=descriptor.value
 }
 if(out.captureUntilCaught&&out.continuousCapture)return null
 return Object.freeze(out)
}
// Pure intent planner, not authorization. The future host must supply separately
// validated, current account-bound authority and native entitlement evidence.
export function planNativeChange(raw:unknown,key:unknown,desired:unknown,writeGranted:boolean,vip:boolean|null):NativeAutomationPatch|null{
 const current=projectNativeAutomation(raw)
 if(!current||writeGranted!==true||typeof key!=='string'||!NATIVE_AUTOMATION_KEYS.includes(key as NativeAutomationKey)||typeof desired!=='boolean')return null
 const k=key as NativeAutomationKey
 if(current[k]===desired)return null
 if(k==='captureUntilCaught'||k==='continuousCapture'){
  if(desired&&vip!==true)return null
  return Object.freeze(k==='captureUntilCaught'?{captureUntilCaught:desired,continuousCapture:false}:{continuousCapture:desired,captureUntilCaught:false})
 }
 return Object.freeze({[k]:desired})
}

export const READ_NATIVE_VIP=String.raw`(()=>{
 const visible=n=>n.checkVisibility({checkOpacity:true,checkVisibilityCSS:true});
 const hosts=document.querySelectorAll('#tr-ativos');
 if(hosts.length!==1||!visible(hosts[0]))return null;
 const rows=hosts[0].querySelectorAll('button.tr-ativo.vip');
 if(rows.length!==1||!visible(rows[0]))return null;
 const badges=rows[0].querySelectorAll('.selo-vip'),times=rows[0].querySelectorAll('.tr-ativo-tempo');
 if(badges.length!==1||!visible(badges[0])||badges[0].textContent.trim()!=='VIP'||times.length!==1||!visible(times[0]))return null;
 const expiry=times[0].getAttribute('data-ate');
 if(expiry!==null&&(!/^[0-9]{1,16}$/.test(expiry)||!Number.isSafeInteger(Number(expiry))||Number(expiry)<=Date.now()))return null;
 return true;
})()`
// Synchronous, fixed native UI operation. No direct transport, retry or assertion
// that the server acknowledged it. Revalidate the observed state at click time.
export function nativeChangeSource(key:NativeAutomationKey,desired:boolean,expected:boolean):string{
 if(!NATIVE_AUTOMATION_KEYS.includes(key)||typeof desired!=='boolean'||typeof expected!=='boolean'||desired===expected)throw new Error('invalid native automation intent')
 return `(()=>{
 const current=${READ_NATIVE_AUTOMATION};
 const key=${JSON.stringify(key)},desired=${desired},expected=${expected};
 if(!current||current[key]!==expected||current.captureUntilCaught&&current.continuousCapture)return 'blocked';
 const visible=n=>n.checkVisibility({checkOpacity:true,checkVisibilityCSS:true});
 const lights=document.querySelectorAll('#eco-placar .eco-luz');
 if(lights.length!==1||!visible(lights[0])||!['cacando','parado','fora'].includes(lights[0].getAttribute('data-estado')))return 'blocked';
 const modals=document.querySelectorAll('#modal');
 if(modals.length>1||modals.length===1&&visible(modals[0]))return 'blocked';
 if(desired&&(key==='captureUntilCaught'||key==='continuousCapture')&&(${READ_NATIVE_VIP})!==true)return 'blocked';
 const selectors={captureUntilCaught:'#auto-ball-captura',continuousCapture:'#auto-ball-sem-parar',autoRevive:'#auto-revive',autoPotion:'#auto-potion',returnToHunt:'#auto-voltar-hunt'};
 const panels=document.querySelectorAll('#p-auto'),nodes=panels[0].querySelectorAll(selectors[key]),node=nodes[0];
 if(nodes.length!==1||!(node instanceof HTMLInputElement)||node.type!=='checkbox'||node.disabled||!visible(node)||node.checked!==expected)return 'blocked';
 node.click();
 return 'dispatched';
 })()`
}
