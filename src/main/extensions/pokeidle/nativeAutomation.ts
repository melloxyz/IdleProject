// PC4.4 source gate. Fixed read-only native DOM observation; not an IPC or
// game-write provider. A checked box is not proof of a server acknowledgement.
export const NATIVE_AUTOMATION_KEYS=['captureUntilCaught','continuousCapture','autoRevive','autoPotion','returnToHunt'] as const
export type NativeAutomationKey=typeof NATIVE_AUTOMATION_KEYS[number]
export type NativeAutomation=Readonly<Record<NativeAutomationKey,boolean>>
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
