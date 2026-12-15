import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { WorkspaceStore, STORE_FILE, BACKUP_FILE, type WorkspaceCrypto } from './workspaceStore'
import { applyAction, emptySnapshot } from './workspace'

const codec:WorkspaceCrypto={available:async()=>true,encrypt:async s=>Buffer.from('fixture:'+s),decrypt:async b=>b.toString().slice(8)}
const journal='workspace.retired-accounts.json'
let root:string
beforeEach(async()=>{root=await mkdtemp(join(tmpdir(),'ip-transition-'))})
afterEach(async()=>{await rm(root,{recursive:true,force:true})})
function fixture(){
  let s=applyAction(emptySnapshot(),{type:'tab/create',id:'game',name:'Fixture',baseUrl:'https://fixture.invalid'})
  for(const id of ['a','b','c'])s=applyAction(s,{type:'account/create',tabId:'game',id,name:'Fixture'})
  s=applyAction(s,{type:'account/setStatus',id:'a',status:'running'})
  s=applyAction(s,{type:'account/setStatus',id:'b',status:'running'})
  return {...s,lastRunningAccountIds:['a','b']}
}
async function seed(entries:unknown){
  const s=new WorkspaceStore(root,codec);await s.load();await s.save(fixture())
  await writeFile(join(root,journal),JSON.stringify({format:1,entries}))
}
describe('published profile transition',()=>{
  it('filters retired accounts and closes pending clear before any view; preserves neighbor',async()=>{
    await seed([['a','pending'],['b','clear-pending']])
    const s=new WorkspaceStore(root,codec),{snapshot}=await s.load()
    expect(Object.keys(snapshot.accounts)).toEqual(['b','c'])
    expect(snapshot.accounts.b.status).toBe('closed')
    expect(snapshot.lastRunningAccountIds).toEqual([])
    expect(s.legacyCleanupIds()).toEqual(['a','b'])
  })
  it('settles only after successful cleanup, and retains retired identity for old backups',async()=>{
    await seed([['a','pending'],['b','clear-pending']])
    const s=new WorkspaceStore(root,codec),{snapshot}=await s.load()
    const cleanup=vi.fn(async(id:string)=>{if(id==='b')throw Error('fixture cleanup failed')})
    await expect(s.completeLegacyTransition(snapshot,cleanup)).rejects.toThrow()
    expect(JSON.parse(await readFile(join(root,journal),'utf8')).entries).toEqual([['a','pending'],['b','clear-pending']])
    const next=new WorkspaceStore(root,codec),loaded=await next.load()
    await next.completeLegacyTransition(loaded.snapshot,async()=>{})
    expect(JSON.parse(await readFile(join(root,journal),'utf8')).entries).toEqual([['a','cleared']])
    await writeFile(join(root,STORE_FILE),'corrupt')
    const recovered=await new WorkspaceStore(root,codec).load()
    expect(recovered.source).toBe('backup')
    expect(Object.keys(recovered.snapshot.accounts)).toEqual(['b','c'])
    expect(recovered.snapshot.accounts.b.status).toBe('closed')
  })
  it('keeps the inherited intent when committing the migrated store fails',async()=>{
    await seed([['a','pending'],['b','clear-pending']])
    const s=new WorkspaceStore(root,codec),{snapshot}=await s.load()
    const before=await readFile(join(root,journal))
    const failure=vi.spyOn(s,'save').mockRejectedValueOnce(Error('fixture save failed'))
    await expect(s.completeLegacyTransition(snapshot,async()=>{})).rejects.toThrow('fixture save failed')
    expect(await readFile(join(root,journal))).toEqual(before)
    failure.mockRestore()
    await s.completeLegacyTransition(snapshot,async()=>{})
    expect((await new WorkspaceStore(root,codec).load()).snapshot.accounts.a).toBeUndefined()
  })
  it('does not impose legacy clear restrictions after successful transition',async()=>{
    await seed([['b','clear-pending']])
    const s=new WorkspaceStore(root,codec),{snapshot}=await s.load()
    await s.completeLegacyTransition(snapshot,async()=>{})
    await s.save(applyAction(snapshot,{type:'account/setStatus',id:'b',status:'running'}))
    expect((await new WorkspaceStore(root,codec).load()).snapshot.accounts.b.status).toBe('running')
  })
  it('retains original files and rejects malformed or nonregular legacy records',async()=>{
    for(const entries of [[['a','pending'],['a','cleared']],[['../a','pending']],[['a','unknown']]]){
      await seed(entries)
      const before=await readFile(join(root,STORE_FILE))
      await expect(new WorkspaceStore(root,codec).load()).rejects.toThrow()
      expect(await readFile(join(root,STORE_FILE))).toEqual(before)
      await rm(join(root,journal))
    }
    await mkdir(join(root,journal))
    await expect(new WorkspaceStore(root,codec).load()).rejects.toThrow()
  })
  it('does not create legacy records or migration writes for ordinary profiles',async()=>{
    const s=new WorkspaceStore(root,codec);await s.load();await s.save(fixture())
    const before=await readFile(join(root,STORE_FILE))
    const next=new WorkspaceStore(root,codec),loaded=await next.load()
    const cleanup=vi.fn(async()=>{})
    await next.completeLegacyTransition(loaded.snapshot,cleanup)
    expect(cleanup).not.toHaveBeenCalled()
    expect(await readFile(join(root,STORE_FILE))).toEqual(before)
    await expect(readFile(join(root,journal))).rejects.toThrow()
    await expect(readFile(join(root,BACKUP_FILE))).rejects.toThrow()
  })
})
