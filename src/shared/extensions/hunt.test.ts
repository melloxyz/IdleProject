import {describe,it,expect} from 'vitest'
import {projectHunt,projectCompanionSnapshot} from '../../main/extensions/pokeidle/hunt'
import {huntSampleFresh} from './hunt'
const raw=()=>({state:'cacando',elapsed:'1:02:03',trainer:'1.234',trainerRate:'900/h',pokemon:'234',pokemonRate:'200/h',profit:'-123',profitRate:'-100/h',kills:'42',killsRate:'40/h',captures:'2',capturesRate:'1,9/h'})
describe('PC3 fixed hunt projection',()=>{
  it('reads displayed totals and hourly rates without inferring from HUD balance',()=>{
    expect(projectHunt(raw())).toEqual({status:'ready',activity:'hunting',elapsedSeconds:3723,trainer:{total:1234,perHour:900},pokemon:{total:234,perHour:200},profit:{total:-123,perHour:-100},kills:{total:42,perHour:40},captures:{total:2,perHour:1.9}})
  })
  it('distinguishes explicit zero from missing, malformed or ambiguous values',()=>{
    const h=projectHunt({...raw(),elapsed:'0:00',trainer:'0',trainerRate:'',pokemon:'1.2k',profit:'-0',kills:'-1',capturesRate:'1,23/h'})
    expect(h.status).toBe('partial');expect(h.elapsedSeconds).toBe(0);expect(h.trainer).toEqual({total:0,perHour:null});expect(h.pokemon.total).toBeNull();expect(h.profit.total).toBe(0);expect(h.kills.total).toBeNull();expect(h.captures.perHour).toBeNull()
  })
  it('does not present disconnected or unknown game state as current',()=>{
    for(const state of ['caindo','unknown',null]){const h=projectHunt({...raw(),state});expect(h.trainer.total).toBeNull();expect(h.elapsedSeconds).toBeNull();expect(h.status).toBe(state==='caindo'?'stale':'unavailable')}
    expect(projectHunt({...raw(),state:'parado'}).activity).toBe('idle')
    expect(projectHunt({...raw(),state:'fora'}).activity).toBe('outside')
  })
  it('rejects excess fields and bounded numeric or time violations',()=>{
    expect(()=>projectHunt({...raw(),token:'x'})).toThrow()
    expect(projectHunt({...raw(),elapsed:'1:60:00',trainer:'9007199254740992',trainerRate:'7/s',capturesRate:'1.234,5/h'})).toMatchObject({elapsedSeconds:null,trainer:{total:null,perHour:null},captures:{perHour:null}})
    expect(projectHunt(null).status).toBe('unavailable')
    expect(()=>projectCompanionSnapshot({hud:{level:'1',gold:'0',xp:'1 / 2'},hunt:raw(),token:'x'})).toThrow()
  })
  it('expires snapshots after fifteen seconds and rejects invalid clock readings',()=>{
    expect(huntSampleFresh(100,15099)).toBe(true)
    expect(huntSampleFresh(100,15100)).toBe(false)
    expect(huntSampleFresh(100,99)).toBe(false)
    expect(huntSampleFresh(NaN,100)).toBe(false)
  })
})
