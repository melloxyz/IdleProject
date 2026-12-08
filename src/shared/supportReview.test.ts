import {describe,it,expect,vi} from 'vitest'
import {SupportReviewSession} from '../main/supportReview'
import {emptySupportDraft} from './support'
import {validateSupportReviewRequest,validateSupportExportRequest} from './supportReview'
const draft={...emptySupportDraft('bug'),summary:'Game fails',description:'token=privateValue'}
const request={draft,selection:{},format:'json' as const}
const fixture=()=>{
  const metadata=vi.fn(()=>({version:'0.4.27',platform:'win32',arch:'x64'}))
  const diagnostics=vi.fn(async()=>({status:'ready' as const,events:[]}))
  const extensions=vi.fn(()=>[{id:'idleproject.hello',version:'1.0.0'}])
  const copy=vi.fn(async(text:string)=>text.length>0)
  const save=vi.fn(async(_text:string,_format:'json'|'text',allowed:()=>boolean)=>allowed()?'saved' as const:'cancelled' as const)
  const session=new SupportReviewSession({metadata,diagnostics,extensions,copy,save,open:async()=>false})
  return {session,metadata,diagnostics,extensions,copy,save}
}
describe('F3 reviewed report capability',()=>{
  it('rejects extra and nonboolean flags, unknown format and caller-controlled data',()=>{
    for(const bad of [{...request,path:'private'},{...request,selection:{events:'yes'}},{...request,format:'html'},{...request,draft:{...draft,secret:'private'}},{...request,metadata:{version:'0.0.0'}}])expect(validateSupportReviewRequest(bad)).toBeNull()
    expect(validateSupportExportRequest({id:'x',action:'copy',path:'private'})).toBeNull()
    expect(validateSupportReviewRequest(request)).not.toBeNull()
  })
  it('does not call optional collectors without explicit selection and copies the exact reviewed bytes once',async()=>{
    const f=fixture()
    const preview=await f.session.prepare(request)
    expect(preview?.content).not.toContain('privateValue')
    expect(f.metadata).not.toHaveBeenCalled()
    expect(f.diagnostics).not.toHaveBeenCalled()
    expect(f.extensions).not.toHaveBeenCalled()
    expect(await f.session.export({id:preview!.id,action:'copy'})).toBe('copied')
    expect(f.copy).toHaveBeenCalledExactlyOnceWith(preview!.content)
    expect(await f.session.export({id:preview!.id,action:'copy'})).toBe('stale')
  })
  it('collects only selected fields and includes only bounded public extension identity',async()=>{
    const f=fixture()
    const preview=await f.session.prepare({...request,selection:{extensions:true,metadata:true,events:true}})
    const report=JSON.parse(preview!.content)
    expect(report.extensions).toEqual([{id:'idleproject.hello',version:'1.0.0'}])
    expect(report.metadata.version).toBe('0.4.27')
    expect(preview!.diagnosticsStatus).toBe('ready')
    expect(f.diagnostics).toHaveBeenCalledTimes(1)
  })
  it('invalidates a prior preview when preparing again or explicitly clearing',async()=>{
    const f=fixture()
    const first=await f.session.prepare(request)
    const second=await f.session.prepare({...request,format:'text'})
    expect(await f.session.export({id:first!.id,action:'copy'})).toBe('stale')
    f.session.invalidate()
    expect(await f.session.export({id:second!.id,action:'copy'})).toBe('stale')
    expect(f.copy).not.toHaveBeenCalled()
  })
  it('does not resurrect a preview after asynchronous collection was cancelled',async()=>{
    const f=fixture()
    let resolve!:()=>void
    f.diagnostics.mockImplementationOnce(()=>new Promise(r=>{resolve=()=>r({status:'ready',events:[]})}))
    const pending=f.session.prepare({...request,selection:{events:true}})
    f.session.invalidate()
    resolve()
    expect(await pending).toBeNull()
    expect(f.copy).not.toHaveBeenCalled()
  })
  it('cancels an in-flight save before writing after invalidation',async()=>{
    const f=fixture()
    let finish!:()=>void
    f.save.mockImplementationOnce((_text,_format,allowed)=>new Promise(r=>{finish=()=>r(allowed()?'saved':'cancelled')}))
    const preview=await f.session.prepare(request)
    const pending=f.session.export({id:preview!.id,action:'save'})
    f.session.invalidate()
    finish()
    expect(await pending).toBe('cancelled')
  })
  it('expires old reviews and never exports arbitrary renderer text',async()=>{
    const f=fixture()
    const preview=await f.session.prepare(request)
    expect(await f.session.export({id:preview!.id,action:'copy',content:'injected'})).toBe('invalid')
    const spy=vi.spyOn(Date,'now').mockReturnValue(Date.now()+16*60*1000)
    try{expect(await f.session.export({id:preview!.id,action:'copy'})).toBe('stale')}finally{spy.mockRestore()}
  })
  it('consumes a failed local export and requires explicit new review before retrying',async()=>{
    const f=fixture(),p=await f.session.prepare(request)
    f.copy.mockRejectedValueOnce(new Error('synthetic clipboard failure'))
    expect(await f.session.export({id:p!.id,action:'copy'})).toBe('failed')
    expect(await f.session.export({id:p!.id,action:'copy'})).toBe('stale')
    expect(f.copy).toHaveBeenCalledTimes(1)
    const next=await f.session.prepare(request)
    expect(await f.session.export({id:next!.id,action:'copy'})).toBe('copied')
    expect(f.copy).toHaveBeenLastCalledWith(next!.content)
  })
  it('does not expose or recollect optional data after a collector throws',async()=>{
    const f=fixture()
    f.diagnostics.mockRejectedValueOnce(new Error('synthetic diagnostic failure'))
    expect(await f.session.prepare({...request,selection:{events:true}})).toBeNull()
    expect(f.copy).not.toHaveBeenCalled()
    expect(f.save).not.toHaveBeenCalled()
    const next=await f.session.prepare(request)
    expect(next?.content).not.toContain('synthetic diagnostic failure')
    expect(f.diagnostics).toHaveBeenCalledTimes(1)
  })
})
