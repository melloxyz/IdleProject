import { describe,it,expect } from 'vitest'
import { nativeCompanionPanels } from './companion'
import { economyDefaultAction, economyPageEligible } from '../../main/extensions/pokeidle/economyPolicy'
import { projectHud } from '../../main/extensions/pokeidle/hud'
const panel=(accountId:string,x:number,width:number)=>({accountId,frame:{x,y:0,width,height:100},marquee:{x,y:0,width,height:30},contents:{x,y:30,width,height:70}})
describe('PC2 requested display refinement',()=>{
  it('preserves the other account bounds, suppresses the replaced view and overlapping native views',()=>{
    const a=panel('a',0,100),b=panel('b',100,100),c=panel('c',90,80)
    expect(nativeCompanionPanels([a,b],['a'])).toEqual([b])
    expect(nativeCompanionPanels([a,b,c],['a'])).toEqual([b])
    expect(nativeCompanionPanels([a,b],[])).toEqual([a,b])
  })
  it('only enables economy on a known safe ready game page, never toggles off',()=>{
    expect(economyPageEligible('https://pokeidle.io/app?ref=fixture')).toBe(true)
    for(const url of ['https://pokeidle.io/','https://other.test/app','https://pokeidle.io.evil.test/app','https://user@pokeidle.io/app'])expect(economyPageEligible(url)).toBe(false)
    expect(economyDefaultAction({applied:false,active:true,ready:true,available:1})).toBe('done')
    expect(economyDefaultAction({applied:false,active:false,ready:true,available:1})).toBe('enable')
    expect(economyDefaultAction({applied:false,active:false,ready:true,available:2})).toBe('wait')
    expect(economyDefaultAction({applied:false,active:false,ready:false,available:1})).toBe('wait')
    expect(economyDefaultAction({applied:true,active:false,ready:true,available:1})).toBe('done')
  })
  it('accepts the observed explicit XP unit, without interpreting abbreviations',()=>{
    expect(projectHud({level:'42',gold:'1.234',xp:'12.345 / 67.890 xp'}).xp).toEqual({current:12345,required:67890})
    expect(projectHud({level:'42',gold:'1.2k',xp:'1 / 2 kxp'}).xp).toBeNull()
  })
})
