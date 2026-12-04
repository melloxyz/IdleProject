import {describe,it,expect} from 'vitest'
import {runInNewContext} from 'node:vm'
import {READ_NATIVE_AUTOMATION,projectNativeAutomation,planNativeChange} from '../../main/extensions/pokeidle/nativeAutomation'
const ids=['auto-ball-captura','auto-ball-sem-parar','auto-revive','auto-potion','auto-voltar-hunt']
function read({hidden=false,duplicate=false,wrongOrigin=false}={}){
 class Input {
  type='checkbox'
  checked=false
  disabled=false
  checkVisibility(){return !hidden}
 }
 const controls=ids.map(()=>new Input())
 controls[2].checked=true
 const panel={checkVisibility:()=>!hidden,querySelectorAll:(s:string)=>{const i=ids.indexOf(s.slice(1));return i<0?[]:duplicate&&i===0?[controls[i],controls[i]]:[controls[i]]}}
 const window: {top?:unknown}={};window.top=window
 return runInNewContext(READ_NATIVE_AUTOMATION,{window,location:{origin:wrongOrigin?'https://other.test':'https://pokeidle.io',pathname:'/app'},HTMLInputElement:Input,document:{querySelectorAll:(s:string)=>s==='#p-auto'?[panel]:[]}})
}
const observed={captureUntilCaught:false,continuousCapture:false,autoRevive:true,autoPotion:false,returnToHunt:false}
describe('PC4.4 native settings boundary',()=>{
 it('reads only the five native controls and rejects inaccessible or ambiguous controls',()=>{
  expect(projectNativeAutomation(read())).toEqual(observed)
  expect(projectNativeAutomation(read({hidden:true}))).toBeNull()
  expect(projectNativeAutomation(read({duplicate:true}))).toBeNull()
  expect(projectNativeAutomation(read({wrongOrigin:true}))).toBeNull()
 })
 it('rejects malformed, missing and contradictory state',()=>{
  expect(projectNativeAutomation({...observed,extra:true})).toBeNull()
  expect(projectNativeAutomation({...observed,autoPotion:'false'})).toBeNull()
  expect(projectNativeAutomation({...observed,captureUntilCaught:true,continuousCapture:true})).toBeNull()
 })
 it('plans a single explicit change only with separately granted authority and known entitlement for capture',()=>{
  expect(planNativeChange(observed,'autoPotion',true,false,null)).toBeNull()
  expect(planNativeChange(observed,'captureUntilCaught',true,true,null)).toBeNull()
  expect(planNativeChange(observed,'captureUntilCaught',true,true,false)).toBeNull()
  expect(planNativeChange({...observed,continuousCapture:true},'captureUntilCaught',true,true,true)).toEqual({captureUntilCaught:true,continuousCapture:false})
  expect(planNativeChange(observed,'autoPotion',true,true,null)).toEqual({autoPotion:true})
  expect(planNativeChange(observed,'autoRevive',true,true,null)).toBeNull()
  expect(planNativeChange(observed,'ballIds',true,true,true)).toBeNull()
 })
})
