import {describe,it,expect} from 'vitest'
import {mkdtemp,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {CompanionConsentStore,CONSENT_FILE} from '../../main/extensions/pokeidle/consentStore'
const id='a0b1c2d3-e4f5-4678-9abc-0123456789ab'
const other='a0b1c2d3-e4f5-4678-9abc-0123456789ac'
describe('persistent Companion read-only intent',()=>{
 it('persists only matching scope/account and revokes durably',async()=>{
  const root=await mkdtemp(join(tmpdir(),'companion-consent-'))
  try{
   const store=await CompanionConsentStore.open(root,'scope-v1')
   expect(store.has(id)).toBe(false)
   await store.allow(id)
   const restored=await CompanionConsentStore.open(root,'scope-v1')
   expect(restored.has(id)).toBe(true)
   expect(restored.has(other)).toBe(false)
   expect((await CompanionConsentStore.open(root,'scope-v2')).has(id)).toBe(false)
   await restored.revoke(id)
   expect((await CompanionConsentStore.open(root,'scope-v1')).has(id)).toBe(false)
  }finally{await rm(root,{recursive:true,force:true})}
 })
 it('fails closed on corrupt contents and invalid identity',async()=>{
  const root=await mkdtemp(join(tmpdir(),'companion-consent-'))
  try{
   const store=await CompanionConsentStore.open(root,'scope-v1')
   await expect(store.allow('invalid')).rejects.toThrow()
   await writeFile(join(root,CONSENT_FILE),'{"format":1,"scope":"scope-v1","accounts":["'+id+'"]}')
   await expect(CompanionConsentStore.open(root,'scope-v1')).rejects.toThrow()
  }finally{await rm(root,{recursive:true,force:true})}
 })
})