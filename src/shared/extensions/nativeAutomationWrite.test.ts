import {describe,it,expect} from 'vitest'
import {runInNewContext} from 'node:vm'
import {nativeChangeSource} from '../../main/extensions/pokeidle/nativeAutomation'
import {validateCompanionCommand} from './companion'
const accountId='a0b1c2d3-e4f5-4678-9abc-0123456789ab'
function execute({vip=true,desired=true,current=false,expected=false,disabled=false,connected=true,modal=false}={}){
 let clicks=0
 class Input{
  type='checkbox';checked=false;disabled=disabled
  checkVisibility(){return true}
  click(){clicks++;this.checked=!this.checked}
 }
 const ids=['auto-ball-captura','auto-ball-sem-parar','auto-revive','auto-potion','auto-voltar-hunt']
 const inputs=ids.map(()=>new Input());inputs[0].checked=current
 const visible={checkVisibility:()=>true}
 const panel={...visible,querySelectorAll:(s:string)=>{const i=ids.indexOf(s.slice(1));return i<0?[]:[inputs[i]]}}
 const badge={...visible,textContent:'VIP'}
 const expiry={...visible,getAttribute:()=>String(Date.now()+86400000)}
 const row={...visible,querySelectorAll:(s:string)=>s==='.selo-vip'?[badge]:s==='.tr-ativo-tempo'?[expiry]:[]}
 const host={...visible,querySelectorAll:()=>vip?[row]:[]}
 const light={...visible,getAttribute:()=>connected?'cacando':'caindo'}
 const window:{top?:unknown}={};window.top=window
 const doc={querySelectorAll:(s:string)=>s==='#p-auto'?[panel]:s==='#tr-ativos'?[host]:s==='#eco-placar .eco-luz'?[light]:s==='#modal'&&modal?[visible]:[]}
 const result=runInNewContext(nativeChangeSource('captureUntilCaught',desired,expected),{location:{origin:'https://pokeidle.io',pathname:'/app'},window,document:doc,HTMLInputElement:Input,Date})
 return {result,clicks}
}
describe('PC4.4 native command',()=>{
 it('accepts only exact typed setting commands',()=>{
  expect(validateCompanionCommand({kind:'automationSet',accountId,key:'captureUntilCaught',desired:true,expected:false})).toBe(true)
  for(const extra of [{key:'buy'},{desired:'true'},{expected:true,desired:true},{script:'x'}])expect(validateCompanionCommand({kind:'automationSet',accountId,key:'captureUntilCaught',desired:true,expected:false,...extra})).toBe(false)
 })
 it('dispatches one native click, never reports server confirmation',()=>{
  expect(execute()).toEqual({result:'dispatched',clicks:1})
  expect(execute({vip:false,current:true,expected:true,desired:false})).toEqual({result:'dispatched',clicks:1})
 })
 it('fails closed without observed entitlement, current state, or available surface',()=>{
  for(const opts of [{vip:false},{current:true},{disabled:true},{connected:false},{modal:true}])expect(execute(opts)).toEqual({result:'blocked',clicks:0})
 })
})
