import {afterEach,describe,expect,it,vi} from 'vitest'
import {type BrowserDescriptor,parseScope} from './contract'
import {BrowserExtensionLifecycle,type BrowserViewBinding,type NativeExtensionInfo,type NativeExtensionSession} from '../../main/browserExtensions/lifecycle'

const A='f00dccc1-5f75-42c3-a947-0123456789a1',B='f00dccc1-5f75-42c3-a947-0123456789a2'
const url='https://fixture.example/game',id='abcdefghijklmnopabcdefghijklmnop'
const descriptor:BrowserDescriptor={id,gameId:'fixture',scope:parseScope({origin:'https://fixture.example',paths:['/game','/game/*']}),version:'1.0.0',digest:'a'.repeat(64),bytes:100,engineMajor:45,policyDigest:'b'.repeat(64),disclosure:{status:'identified',transfers:[{endpoint:'https://metrics.example/report',categories:['synthetic stats']}]}}
const path='verified/path'

function native(){
 const loaded=new Map<string,NativeExtensionInfo>()
 const runtime:NativeExtensionSession={
   key:{},list:()=>[...loaded.values()],
   load:vi.fn(async(_path,entry)=>{const result={id:entry.id,version:entry.version,path:_path};loaded.set(result.id,result);return result}),
   remove:vi.fn(id=>{loaded.delete(id)})
 }
 return {runtime,loaded}
}
function view(accountId:string,runtime:NativeExtensionSession){
 let alive=true,blank=true,unique=true,current=true
 const binding:BrowserViewBinding={key:{},accountId,runtime,isAlive:()=>alive,isBlank:()=>blank,isCurrent:()=>current,isOnlyView:()=>unique}
 return {binding,close:()=>{alive=false;current=false},commit:()=>{blank=false},secondary:()=>{unique=false}}
}
function deferred<T>(){let resolve!:(value:T)=>void;const promise=new Promise<T>(r=>{resolve=r});return {promise,resolve}}
function setup(){
 const grants=new Map<string,BrowserDescriptor[]>([[A,[descriptor]]])
 const verify=vi.fn(async()=>path)
 const lifecycle=new BrowserExtensionLifecycle({desired:(accountId,liveUrl)=>liveUrl.startsWith(url)?grants.get(accountId)??[]:[],verify,timeoutMs:100})
 return {lifecycle,grants,verify}
}
afterEach(()=>{vi.restoreAllMocks()})

describe('browser extension lifecycle, no live game',()=>{
 it('loads only opted-in account before navigation and denies other origins, routes and popups',async()=>{
  const {lifecycle,grants}=setup(),a=native(),b=native(),av=view(A,a.runtime),bv=view(B,b.runtime)
  expect(lifecycle.needsPreparation(A,url)).toBe(true)
  expect(lifecycle.needsPreparation(B,url)).toBe(false)
  expect(await lifecycle.prepare(av.binding,url)).toBe('active')
  av.commit()
  expect(lifecycle.allowNavigation(av.binding,url+'/map')).toBe(true)
  expect(lifecycle.allowNavigation(av.binding,'https://login.example/')).toBe(false)
  expect(lifecycle.allowNavigation(av.binding,'https://fixture.example/other')).toBe(false)
  expect(lifecycle.allowPopup(av.binding)).toBe(false)
  expect(lifecycle.allowPopup(bv.binding)).toBe(true)
  expect(b.loaded.size).toBe(0)
  grants.set(B,[descriptor])
  expect(await lifecycle.prepare(bv.binding,url)).toBe('active')
  expect(a.loaded.size).toBe(1);expect(b.loaded.size).toBe(1)
  av.close();lifecycle.retire(av.binding)
  expect(a.loaded.size).toBe(0);expect(b.loaded.size).toBe(1)
  expect(lifecycle.allowNavigation(bv.binding,url)).toBe(true)
 })
 it('rejects wrong live route even if caller supplies a broad desired list',async()=>{
  const a=native(),v=view(A,a.runtime)
  const lifecycle=new BrowserExtensionLifecycle({desired:()=>[descriptor],verify:async()=>path,timeoutMs:100})
  expect(await lifecycle.prepare(v.binding,'https://fixture.example/private')).toBe('blocked')
  expect(a.loaded.size).toBe(0)
 })
 it('rejects session alias, already navigated, secondary views and unknown native registry',async()=>{
  const {lifecycle,grants}=setup(),a=native(),v=view(A,a.runtime)
  await lifecycle.prepare(v.binding,url)
  grants.set(B,[descriptor])
  expect(await lifecycle.prepare(view(B,a.runtime).binding,url)).toBe('blocked')
  const b=native(),bv=view(B,b.runtime);bv.commit()
  expect(await lifecycle.prepare(bv.binding,url)).toBe('blocked')
  const c=native(),cv=view(B,c.runtime);cv.secondary()
  expect(await lifecycle.prepare(cv.binding,url)).toBe('blocked')
  const d=native(),dv=view(B,d.runtime);d.loaded.set('unknown',{id:'unknown',version:'1',path:'unknown'})
  expect(await lifecycle.prepare(dv.binding,url)).toBe('blocked')
  expect(d.runtime.remove).not.toHaveBeenCalled()
 })
 it('invalidates pending verification on retirement before native load',async()=>{
  const a=native(),v=view(A,a.runtime),gate=deferred<string>()
  const lifecycle=new BrowserExtensionLifecycle({desired:()=>[descriptor],verify:()=>gate.promise,timeoutMs:1000})
  const pending=lifecycle.prepare(v.binding,url)
  expect(lifecycle.allowNavigation(v.binding,url)).toBe(false)
  v.close();lifecycle.retire(v.binding)
  gate.resolve(path)
  expect(await pending).toBe('blocked')
  expect(a.runtime.load).not.toHaveBeenCalled()
  expect(a.loaded.size).toBe(0)
 })
 it('quarantines an unresolved native load and removes its late result before reuse',async()=>{
  const a=native(),v=view(A,a.runtime),gate=deferred<NativeExtensionInfo>()
  a.runtime.load=vi.fn(async()=>{const result=await gate.promise;a.loaded.set(result.id,result);return result})
  const lifecycle=new BrowserExtensionLifecycle({desired:()=>[descriptor],verify:async()=>path,timeoutMs:30})
  expect(await lifecycle.prepare(v.binding,url)).toBe('blocked')
  expect(lifecycle.allowNavigation(v.binding,url)).toBe(false)
  v.close();lifecycle.retire(v.binding)
  const replacement=view(A,a.runtime)
  expect(await lifecycle.prepare(replacement.binding,url)).toBe('blocked')
  gate.resolve({id,version:'1.0.0',path})
  // Wait for the late-result removal, not merely an initially empty map.
  await vi.waitFor(()=>{expect(a.runtime.remove).toHaveBeenCalledWith(id);expect(a.loaded.size).toBe(0)})
  a.runtime.load=vi.fn(async()=>{const result={id,version:'1.0.0',path};a.loaded.set(id,result);return result})
  expect(await lifecycle.prepare(replacement.binding,url)).toBe('active')
 })
 it('removes wrong returned version and only allows plain fallback from blank safe view',async()=>{
  const {lifecycle}=setup(),a=native(),v=view(A,a.runtime)
  a.runtime.load=vi.fn(async()=>{const result={id,version:'9.0.0',path};a.loaded.set(id,result);return result})
  expect(await lifecycle.prepare(v.binding,url)).toBe('plain')
  expect(a.loaded.size).toBe(0)
  expect(lifecycle.allowNavigation(v.binding,url)).toBe(true)
 })
 it('revokes authority synchronously, cannot reuse still-live residual document',async()=>{
  const {lifecycle,grants}=setup(),a=native(),v=view(A,a.runtime)
  await lifecycle.prepare(v.binding,url);v.commit()
  grants.delete(A);lifecycle.retire(v.binding)
  expect(a.loaded.size).toBe(0)
  expect(lifecycle.allowNavigation(v.binding,url)).toBe(false)
  const replacement=view(A,a.runtime)
  expect(await lifecycle.prepare(replacement.binding,url)).toBe('blocked')
  v.close();lifecycle.retire(v.binding)
  expect(await lifecycle.prepare(replacement.binding,url)).toBe('plain')
 })
 it('retires and requests immediate document destruction only for invalidated accounts',async()=>{
  const {lifecycle,grants}=setup(),a=native(),b=native(),av=view(A,a.runtime),bv=view(B,b.runtime)
  grants.set(B,[descriptor])
  expect(await lifecycle.prepare(av.binding,url)).toBe('active')
  expect(await lifecycle.prepare(bv.binding,url)).toBe('active')
  av.commit();bv.commit();grants.delete(A)
  const close=vi.fn((binding:BrowserViewBinding)=>{
   expect(binding).toBe(av.binding)
   expect(a.loaded.size).toBe(0)
   expect(lifecycle.allowNavigation(binding,url)).toBe(false)
   av.close()
  })
  expect(lifecycle.retireUnauthorized(close)).toEqual([A])
  expect(close).toHaveBeenCalledTimes(1)
  expect(lifecycle.canReleaseAccount(A)).toBe(true)
  expect(lifecycle.allowNavigation(bv.binding,url)).toBe(true)
  expect(b.loaded.size).toBe(1)
 })
 it('blocks active navigation if the native registry unexpectedly changes',async()=>{
  const {lifecycle}=setup(),a=native(),v=view(A,a.runtime)
  expect(await lifecycle.prepare(v.binding,url)).toBe('active')
  a.loaded.clear()
  expect(lifecycle.allowNavigation(v.binding,url)).toBe(false)
  expect(lifecycle.allowPopup(v.binding)).toBe(false)
 })
 it('rejects same id and version with a different native path and retires only the affected account',async()=>{
  const {lifecycle,grants}=setup(),a=native(),b=native(),av=view(A,a.runtime),bv=view(B,b.runtime)
  grants.set(B,[descriptor])
  expect(await lifecycle.prepare(av.binding,url)).toBe('active')
  expect(await lifecycle.prepare(bv.binding,url)).toBe('active')
  av.commit();bv.commit()
  a.loaded.set(id,{id,version:descriptor.version,path:'different/path'})
  expect(lifecycle.allowNavigation(av.binding,url)).toBe(false)
  const close=vi.fn((binding:BrowserViewBinding)=>{expect(binding).toBe(av.binding);av.close()})
  expect(lifecycle.retireUnauthorized(close)).toEqual([A])
  expect(lifecycle.canReleaseAccount(A)).toBe(true)
  expect(lifecycle.allowNavigation(bv.binding,url)).toBe(true)
  expect(b.loaded.size).toBe(1)
 })
 it('blocks when removing an owned extension fails, not a silent plain fallback',async()=>{
  const {lifecycle,grants}=setup(),a=native(),v=view(A,a.runtime)
  await lifecycle.prepare(v.binding,url);v.commit()
  a.runtime.remove=vi.fn(()=>{throw Error('native unload fault')})
  grants.delete(A);v.close();lifecycle.retire(v.binding)
  expect(a.loaded.size).toBe(1)
  expect(await lifecycle.prepare(view(A,a.runtime).binding,url)).toBe('blocked')
 })
})
