import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdtemp, mkdir, writeFile, rm, link, symlink, readdir, open, rename } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { readSupportDiagnostics } from '../main/supportDiagnostics'

vi.mock('node:fs/promises',async importOriginal=>{
  const actual=await importOriginal<typeof import('node:fs/promises')>()
  return {...actual,open:vi.fn(actual.open)}
})
let profile:string, diagnostics:string
const now=new Date('2026-12-07T10:30:00.000Z')
const line=(code:number,extra:Record<string,unknown>={})=>JSON.stringify({at:new Date(now.getTime()-1000+code).toISOString(),event:'game-load-failed',code,...extra})+'\n'
beforeEach(async()=>{
  profile=await mkdtemp(join(tmpdir(),'idle-f3-read-'))
  diagnostics=join(profile,'diagnostics')
  await mkdir(diagnostics)
})
afterEach(async()=>{vi.mocked(open).mockReset();await rm(profile,{recursive:true,force:true})})
describe('F3 bounded diagnostic file collector',()=>{
  it('reads both fixed rotated files and returns only allowlisted fields',async()=>{
    await writeFile(join(diagnostics,'events.previous.jsonl'),line(1,{token:'private'}))
    await writeFile(join(diagnostics,'events.jsonl'),line(2,{url:'https://private.invalid',diagnosticId:'forged',severity:'fatal'}))
    await writeFile(join(diagnostics,'other.jsonl'),line(3))
    const result=await readSupportDiagnostics(profile,now)
    expect(result.status).toBe('ready')
    expect(result.events.map(e=>e.code)).toEqual([1,2])
    expect(result.events.every(e=>e.diagnosticId==='GAME-001'&&e.severity==='warning')).toBe(true)
    expect(JSON.stringify(result)).not.toContain('private')
  })
  it('does not create missing diagnostic directories or files',async()=>{
    await rm(diagnostics,{recursive:true})
    expect(await readSupportDiagnostics(profile,now)).toEqual({status:'empty',events:[]})
    expect(await readdir(profile)).toEqual([])
  })
  it('drops partial final lines, invalid UTF8 and malformed JSON without leaking raw content',async()=>{
    await writeFile(join(diagnostics,'events.jsonl'),Buffer.concat([
      Buffer.from(line(1)),Buffer.from([0xff,10]),Buffer.from('{bad secret}\n'),Buffer.from(line(2).trimEnd())
    ]))
    const result=await readSupportDiagnostics(profile,now)
    expect(result.status).toBe('partial')
    expect(result.events.map(e=>e.code)).toEqual([1])
    expect(JSON.stringify(result)).not.toContain('secret')
  })
  it('rejects oversize files and retains a safe rotated file',async()=>{
    await writeFile(join(diagnostics,'events.previous.jsonl'),line(1))
    await writeFile(join(diagnostics,'events.jsonl'),Buffer.alloc(1024*1024+1,120))
    const result=await readSupportDiagnostics(profile,now)
    expect(result.status).toBe('partial')
    expect(result.events.map(e=>e.code)).toEqual([1])
  })
  it('rejects hard links and directory-shaped diagnostic files',async()=>{
    const outside=join(profile,'private.jsonl')
    await writeFile(outside,line(91))
    await link(outside,join(diagnostics,'events.jsonl'))
    await mkdir(join(diagnostics,'events.previous.jsonl'))
    expect(await readSupportDiagnostics(profile,now)).toEqual({status:'unavailable',events:[]})
  })
  it('rejects redirected diagnostics directories even with valid events',async()=>{
    await rm(diagnostics,{recursive:true})
    const outside=join(profile,'other')
    await mkdir(outside)
    await writeFile(join(outside,'events.jsonl'),line(92))
    await symlink(outside,diagnostics,process.platform==='win32'?'junction':'dir')
    expect(await readSupportDiagnostics(profile,now)).toEqual({status:'unavailable',events:[]})
  })
  it.skipIf(process.platform==='win32')('rejects symbolic links to diagnostic files',async()=>{
    const outside=join(profile,'private.jsonl')
    await writeFile(outside,line(93))
    await symlink(outside,join(diagnostics,'events.jsonl'))
    expect(await readSupportDiagnostics(profile,now)).toEqual({status:'unavailable',events:[]})
  })
  it('handles many empty lines without materializing an unbounded line array',async()=>{
    await writeFile(join(diagnostics,'events.jsonl'),'\n'.repeat(1024*1024-256)+line(1))
    const result=await readSupportDiagnostics(profile,now)
    expect(result.status).toBe('ready')
    expect(result.events.map(e=>e.code)).toEqual([1])
  })
  it('fails closed if a file is replaced by a hard link between inspection and open',async()=>{
    const current=join(diagnostics,'events.jsonl'),outside=join(profile,'private.jsonl')
    await writeFile(current,line(1))
    await writeFile(outside,line(99))
    const actual=await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises')
    vi.mocked(open).mockImplementationOnce(async (...args:Parameters<typeof open>)=>{
      await rename(current,join(diagnostics,'old.jsonl'))
      await link(outside,current)
      return actual.open(...args)
    })
    expect(await readSupportDiagnostics(profile,now)).toEqual({status:'unavailable',events:[]})
  })
  it('retains no more than fifty recent events across both files',async()=>{
    await writeFile(join(diagnostics,'events.previous.jsonl'),Array.from({length:40},(_,i)=>line(i)).join(''))
    await writeFile(join(diagnostics,'events.jsonl'),Array.from({length:40},(_,i)=>line(i+40)).join(''))
    expect((await readSupportDiagnostics(profile,now)).events.map(e=>e.code)).toEqual(Array.from({length:50},(_,i)=>i+30))
  })
})
