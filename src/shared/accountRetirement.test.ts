import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { WorkspaceStore, STORE_FILE, RETIRED_ACCOUNTS_FILE, type WorkspaceCrypto } from './workspaceStore'
import { applyAction, emptySnapshot } from './workspace'
const crypto:WorkspaceCrypto={available:async()=>false,encrypt:async()=>{throw Error('unavailable')},decrypt:async()=>{throw Error('unavailable')}}
let dir:string
beforeEach(async()=>{dir=await mkdtemp(join(tmpdir(),'ip-retire-'))})
afterEach(async()=>{await rm(dir,{recursive:true,force:true})})
function fixture(){
  let s=applyAction(emptySnapshot(),{type:'tab/create',id:'tab-a',name:'Fixture',baseUrl:'https://game.invalid'})
  for(const id of ['acc-a','acc-b'])s=applyAction(s,{type:'account/create',tabId:'tab-a',id,name:'Fixture'})
  return applyAction(s,{type:'account/setStatus',id:'acc-a',status:'running'})
}
describe('AS2 durable deletion intents',()=>{
  it('filters pending deletion before returning a recovered snapshot and keeps the neighbor',async()=>{
    const store=new WorkspaceStore(dir,crypto)
    await store.load()
    await store.save(fixture())
    await store.retireAccounts(['acc-a'])
    const recovered=new WorkspaceStore(dir,crypto)
    const loaded=await recovered.load()
    expect(Object.keys(loaded.snapshot.accounts)).toEqual(['acc-b'])
    expect(loaded.snapshot.tabs[0].accountOrder).toEqual(['acc-b'])
    expect(loaded.snapshot.lastRunningAccountIds).not.toContain('acc-a')
    expect(recovered.pendingRetirements()).toEqual(['acc-a'])
  })
  it('never reattaches a completed deletion from a rolling backup',async()=>{
    const store=new WorkspaceStore(dir,crypto);await store.load()
    const snapshot=fixture()
    await store.save(snapshot)
    await store.retireAccounts(['acc-a'])
    await store.save(applyAction(snapshot,{type:'account/delete',id:'acc-a'}))
    await store.finishRetirements(['acc-a'])
    await writeFile(join(dir,STORE_FILE),'invalid primary')
    const recovered=new WorkspaceStore(dir,crypto)
    const loaded=await recovered.load()
    expect(loaded.source).toBe('backup')
    expect(Object.keys(loaded.snapshot.accounts)).toEqual(['acc-b'])
    expect(recovered.pendingRetirements()).toEqual([])
    // Even an old in-memory snapshot cannot save the retired ID again.
    await recovered.save(snapshot)
    expect(Object.keys((await new WorkspaceStore(dir,crypto).load()).snapshot.accounts)).toEqual(['acc-b'])
  })
  it('serializes intent writes, keeps unfinished cleanup and rejects invalid IDs',async()=>{
    const store=new WorkspaceStore(dir,crypto);await store.load()
    await Promise.all([store.retireAccounts(['acc-a']),store.retireAccounts(['acc-b'])])
    await store.finishRetirements(['acc-a'])
    expect(store.pendingRetirements()).toEqual(['acc-b'])
    await expect(store.retireAccounts(['../other'])).rejects.toThrow()
    const raw=JSON.parse(await readFile(join(dir,RETIRED_ACCOUNTS_FILE),'utf8'))
    expect(raw).toEqual({format:1,entries:[['acc-a','cleared'],['acc-b','pending']]})
  })
  it('keeps the same identity closed on restart until a pending clear finishes',async()=>{
    const store=new WorkspaceStore(dir,crypto);await store.load();await store.save(fixture())
    await store.beginSessionClear('acc-a')
    const recovery=new WorkspaceStore(dir,crypto)
    const loaded=await recovery.load()
    expect(loaded.snapshot.accounts['acc-a'].status).toBe('closed')
    expect(loaded.snapshot.accounts['acc-b']).toBeDefined()
    expect(recovery.pendingSessionClears()).toEqual(['acc-a'])
    await recovery.finishSessionClear('acc-a')
    expect(recovery.pendingSessionClears()).toEqual([])
    await recovery.save(fixture())
    expect((await new WorkspaceStore(dir,crypto).load()).snapshot.accounts['acc-a'].status).toBe('running')
  })
  it('persists only sanitized URL metadata without changing the live snapshot',async()=>{
    const store=new WorkspaceStore(dir,crypto);await store.load()
    const snapshot=fixture()
    const marker='as2-fixture-persistence-token'
    snapshot.tabs[0].baseUrl='https://game.invalid/?ref=public&token='+marker
    snapshot.accounts['acc-a'].url='https://game.invalid/#access_token='+marker
    snapshot.accounts['acc-a'].homeUrl=snapshot.tabs[0].baseUrl
    await store.save(snapshot)
    await store.checkpoint(snapshot)
    const loaded=await new WorkspaceStore(dir,crypto).load()
    expect(JSON.stringify(loaded.snapshot)).not.toContain(marker)
    expect(loaded.snapshot.tabs[0].baseUrl).toContain('ref=public')
    expect(snapshot.accounts['acc-a'].url).toContain(marker)
  })
  it('fails closed if the deletion journal exists but cannot be validated',async()=>{
    const store=new WorkspaceStore(dir,crypto);await store.load();await store.save(fixture())
    await writeFile(join(dir,RETIRED_ACCOUNTS_FILE),JSON.stringify({format:1,entries:[['acc-a','pending'],['acc-a','cleared']]}))
    await expect(new WorkspaceStore(dir,crypto).load()).rejects.toThrow()
  })
})
