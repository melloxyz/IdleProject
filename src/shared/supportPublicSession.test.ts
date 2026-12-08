import { describe, expect, it, vi } from 'vitest'
import { SupportReviewSession } from '../main/supportReview'
import { emptySupportDraft } from './support'
import { publicIssueDestination } from './supportPublic'
const draft={...emptySupportDraft('bug'),summary:'Blank screen',description:'token=privateFixture'}
const request={purpose:'public' as const,draft,selection:{}}
const approve=(id:string)=>({id,acknowledged:true})
function fixture(){
  const metadata=vi.fn(()=>({version:'0.4.28',platform:'win32',arch:'x64'}))
  const diagnostics=vi.fn(async()=>({status:'ready' as const,events:[]}))
  const extensions=vi.fn(()=>[])
  const copy=vi.fn(async(text:string)=>text.length>0)
  const save=vi.fn(async()=> 'saved' as const)
  const open=vi.fn(async(url:string)=>url===publicIssueDestination('bug'))
  return {session:new SupportReviewSession({metadata,diagnostics,extensions,copy,save,open}),metadata,diagnostics,extensions,copy,save,open}
}
describe('F4 main-owned public handoff',()=>{
  it('prepares without external action, then copies exact preview and opens only fixed form once',async()=>{
    const f=fixture(),p=await f.session.preparePublic(request)
    expect(p?.content).not.toContain('privateFixture')
    expect(p?.destination).toBe(publicIssueDestination('bug'))
    expect(f.copy).not.toHaveBeenCalled()
    expect(f.open).not.toHaveBeenCalled()
    expect(f.metadata).not.toHaveBeenCalled()
    expect(f.diagnostics).not.toHaveBeenCalled()
    expect(f.extensions).not.toHaveBeenCalled()
    expect(await f.session.handoff(approve(p!.id))).toBe('opened')
    expect(f.copy).toHaveBeenCalledExactlyOnceWith(p!.content)
    expect(f.open).toHaveBeenCalledExactlyOnceWith(p!.destination)
    expect(f.copy.mock.invocationCallOrder[0]).toBeLessThan(f.open.mock.invocationCallOrder[0])
    expect(await f.session.handoff(approve(p!.id))).toBe('stale')
    expect(await f.session.retryPublic(approve(p!.id))).toBe('stale')
  })
  it('keeps local and public capabilities separate, including explicit consent',async()=>{
    const f=fixture(),local=await f.session.prepare({draft,selection:{},format:'json'})
    expect(await f.session.handoff(approve(local!.id))).toBe('stale')
    const p=await f.session.preparePublic(request)
    expect(await f.session.export({id:p!.id,action:'copy'})).toBe('stale')
    expect(await f.session.handoff({id:p!.id,acknowledged:false})).toBe('invalid')
    expect(await f.session.handoff({...approve(p!.id),url:'https://evil.invalid'})).toBe('invalid')
    expect(f.copy).not.toHaveBeenCalled()
    expect(f.open).not.toHaveBeenCalled()
    expect(await f.session.handoff(approve(p!.id))).toBe('opened')
  })
  it('stops when clipboard fails, with no browser or retry capability',async()=>{
    const f=fixture(),p=await f.session.preparePublic(request)
    f.copy.mockResolvedValueOnce(false)
    expect(await f.session.handoff(approve(p!.id))).toBe('copy-failed')
    expect(f.open).not.toHaveBeenCalled()
    expect(await f.session.retryPublic(approve(p!.id))).toBe('stale')
  })
  it('reports partial success and retries only the fixed browser destination without copying again',async()=>{
    const f=fixture(),p=await f.session.preparePublic(request)
    f.open.mockRejectedValueOnce(new Error('synthetic failure'))
    expect(await f.session.handoff(approve(p!.id))).toBe('copied-open-failed')
    expect(await f.session.handoff(approve(p!.id))).toBe('stale')
    expect(await f.session.retryPublic(approve(p!.id))).toBe('opened')
    expect(f.copy).toHaveBeenCalledTimes(1)
    expect(f.open.mock.calls).toEqual([[p!.destination],[p!.destination]])
    expect(await f.session.retryPublic(approve(p!.id))).toBe('stale')
  })
  it('invalidates pending copy before browser dispatch and does not allow retry',async()=>{
    const f=fixture(),p=await f.session.preparePublic(request)
    let finish!:(value:boolean)=>void
    f.copy.mockImplementationOnce(()=>new Promise(r=>{finish=r}))
    const pending=f.session.handoff(approve(p!.id))
    expect(await f.session.handoff(approve(p!.id))).toBe('busy')
    f.session.invalidate()
    finish(true)
    expect(await pending).toBe('copied-cancelled')
    expect(f.open).not.toHaveBeenCalled()
    expect(await f.session.retryPublic(approve(p!.id))).toBe('stale')
  })
  it('invalidates retry after new review and expires old review',async()=>{
    const f=fixture(),p=await f.session.preparePublic(request)
    f.open.mockResolvedValueOnce(false)
    expect(await f.session.handoff(approve(p!.id))).toBe('copied-open-failed')
    const next=await f.session.preparePublic(request)
    expect(await f.session.retryPublic(approve(p!.id))).toBe('stale')
    const clock=vi.spyOn(Date,'now').mockReturnValue(Date.now()+16*60*1000)
    try{expect(await f.session.handoff(approve(next!.id))).toBe('stale')}finally{clock.mockRestore()}
    expect(f.copy).toHaveBeenCalledTimes(1)
  })
  it('collects selected context once and never recollects during a handoff',async()=>{
    const f=fixture(),p=await f.session.preparePublic({...request,selection:{metadata:true,events:true,extensions:true}})
    expect(p?.content).toContain('## Metadata')
    expect(p?.content).toContain('## Diagnostics')
    expect(p?.content).toContain('## Extensions')
    expect(await f.session.handoff(approve(p!.id))).toBe('opened')
    for(const collect of [f.metadata,f.diagnostics,f.extensions])expect(collect).toHaveBeenCalledTimes(1)
  })
  it('does not recreate a retry receipt if navigation invalidated an in-flight failed open',async()=>{
    const f=fixture(),p=await f.session.preparePublic(request)
    let finish!:(value:boolean)=>void
    f.open.mockImplementationOnce(()=>new Promise(r=>{finish=r}))
    const pending=f.session.handoff(approve(p!.id))
    await Promise.resolve()
    expect(f.open).toHaveBeenCalledTimes(1)
    f.session.invalidate()
    finish(false)
    expect(await pending).toBe('copied-cancelled')
    expect(await f.session.retryPublic(approve(p!.id))).toBe('stale')
    expect(f.copy).toHaveBeenCalledTimes(1)
  })
  it('expires retry receipts and never opens an expired destination',async()=>{
    const f=fixture(),p=await f.session.preparePublic(request)
    f.open.mockResolvedValueOnce(false)
    expect(await f.session.handoff(approve(p!.id))).toBe('copied-open-failed')
    const clock=vi.spyOn(Date,'now').mockReturnValue(Date.now()+16*60*1000)
    try{expect(await f.session.retryPublic(approve(p!.id))).toBe('stale')}finally{clock.mockRestore()}
    expect(f.open).toHaveBeenCalledTimes(1)
    expect(f.copy).toHaveBeenCalledTimes(1)
  })
  it('does not let renderer-side changes to the returned preview alter copied bytes or URL',async()=>{
    const f=fixture(),p=await f.session.preparePublic(request)
    const exact=p!.content,destination=p!.destination
    p!.content='injected'
    p!.destination='https://example.invalid'
    expect(await f.session.handoff(approve(p!.id))).toBe('opened')
    expect(f.copy).toHaveBeenCalledExactlyOnceWith(exact)
    expect(f.open).toHaveBeenCalledExactlyOnceWith(destination)
  })
  it('does not restore a public review after async collection invalidation',async()=>{
    const f=fixture()
    let finish!:()=>void
    f.diagnostics.mockImplementationOnce(()=>new Promise(r=>{finish=()=>r({status:'ready',events:[]})}))
    const pending=f.session.preparePublic({...request,selection:{events:true}})
    f.session.invalidate()
    finish()
    expect(await pending).toBeNull()
    expect(f.open).not.toHaveBeenCalled()
  })
  it.each(['bug','suggestion','other'] as const)('opens the fixed category form for %s without collecting optional data',async(kind)=>{
    const f=fixture()
    f.open.mockResolvedValueOnce(true)
    const p=await f.session.preparePublic({...request,draft:{...emptySupportDraft(kind),summary:'Synthetic title',description:'Synthetic description'}})
    expect(p?.destination).toBe(publicIssueDestination(kind))
    expect(f.copy).not.toHaveBeenCalled()
    expect(f.open).not.toHaveBeenCalled()
    expect(await f.session.handoff(approve(p!.id))).toBe('opened')
    expect(f.copy).toHaveBeenCalledExactlyOnceWith(p!.content)
    expect(f.open).toHaveBeenCalledExactlyOnceWith(publicIssueDestination(kind))
    for(const collect of [f.metadata,f.diagnostics,f.extensions])expect(collect).not.toHaveBeenCalled()
  })
  it('invalidates a public preview when the clock moves backwards',async()=>{
    const f=fixture(),start=Date.now()
    const clock=vi.spyOn(Date,'now').mockReturnValue(start)
    try{
      const p=await f.session.preparePublic(request)
      clock.mockReturnValue(start-1)
      expect(await f.session.handoff(approve(p!.id))).toBe('stale')
      clock.mockReturnValue(start)
      expect(await f.session.handoff(approve(p!.id))).toBe('stale')
      expect(f.copy).not.toHaveBeenCalled()
      expect(f.open).not.toHaveBeenCalled()
    }finally{clock.mockRestore()}
  })
})
