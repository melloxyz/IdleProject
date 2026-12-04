import { describe,it,expect,vi } from 'vitest'
import { projectHud, HudReadGate, POKEIDLE_ORIGIN, POKEIDLE_EXTENSION } from '../../main/extensions/pokeidle/hud'
import { ProjectedCapabilityBroker } from '../../main/extensions/capabilityBroker'
const id='a0b1c2d3-e4f5-4678-9abc-0123456789ab', digest='a'.repeat(64)
const raw={level:'42',gold:'1.234',xp:'100 / 250'}
describe('PC1 HUD contract',()=>{
  it('returns fixed bounded numeric projection without names or identity',()=>{
    expect(projectHud(raw)).toEqual({status:'ready',level:42,gold:1234,xp:{current:100,required:250}})
    expect(projectHud({level:'42',gold:'0',xp:null})).toEqual({status:'partial',level:42,gold:0,xp:null})
    expect(projectHud({level:null,gold:null,xp:null})).toEqual({status:'unavailable',level:null,gold:null,xp:null})
    expect(()=>projectHud({...raw,token:'secret'})).toThrow()
  })
  it('fails closed on ambiguous, oversized, invalid or missing values',()=>{
    expect(projectHud({level:'-1',gold:'1.2k',xp:'200 / 100'})).toEqual({status:'unavailable',level:null,gold:null,xp:null})
    expect(projectHud({level:'1'.repeat(100),gold:'9007199254740992',xp:'0 / 0'}).status).toBe('unavailable')
    expect(projectHud({level:'1',gold:'1,234.567',xp:'0 / 100'})).toEqual({status:'partial',level:1,gold:null,xp:{current:0,required:100}})
  })
  it('limits read cadence and does not allow concurrent or aborted reads',async()=>{
    let now=0
    const gate=new HudReadGate(()=>now), source={}
    let finish!:(v:unknown)=>void
    const read=vi.fn(()=>new Promise(resolve=>{finish=resolve}))
    const controller=new AbortController()
    const pending=gate.read(source,controller.signal,read)
    await expect(gate.read(source,controller.signal,read)).rejects.toThrow()
    controller.abort();finish(raw)
    await expect(pending).rejects.toThrow()
    await expect(gate.read(source,new AbortController().signal,read)).rejects.toThrow()
    now=1000
    await expect(gate.read(source,new AbortController().signal,async()=>raw)).resolves.toEqual(raw)
    expect(read).toHaveBeenCalledTimes(1)
  })
  it('uses exact authority, installed digest and generation before and after a read',async()=>{
    let generation=1, granted=false
    const authority=()=>granted?{digest,origin:POKEIDLE_ORIGIN,revision:1,permissions:['game.state.read' as const]}:null
    const broker=new ProjectedCapabilityBroker(authority,()=>({origin:POKEIDLE_ORIGIN,generation}),async()=>{generation++;return raw},projectHud)
    expect(()=>broker.open(POKEIDLE_EXTENSION,id,digest)).toThrow()
    granted=true
    expect(()=>broker.open(POKEIDLE_EXTENSION,id,'b'.repeat(64))).toThrow()
    const lease=broker.open(POKEIDLE_EXTENSION,id,digest)
    await expect(broker.read(lease)).rejects.toThrow()
    await expect(broker.read(lease)).rejects.toThrow()
  })
})
