import {describe,it,expect} from 'vitest'
import {runInNewContext} from 'node:vm'
import {READ_SPECIES_SPRITE} from '../../main/extensions/pokeidle/speciesSprite'
const png='data:image/png;base64,fixture'
function capture(options:{alpha?:number;width?:number;hidden?:boolean;tainted?:boolean;count?:number}={}){
 class Canvas {
  width=options.width??32
  height=32
  checkVisibility(){return !options.hidden}
 }
 const canvas=new Canvas()
 const context={drawImage(){if(options.tainted)throw Error('tainted')},getImageData(){return {data:new Uint8ClampedArray([0,0,0,options.alpha??255])}}}
 const root={querySelectorAll:(selector:string)=>selector===':scope > canvas'?Array.from({length:options.count??1},()=>canvas):[]}
 return runInNewContext(READ_SPECIES_SPRITE,{HTMLCanvasElement:Canvas,HTMLImageElement:class {},document:{createElement:()=>({width:0,height:0,getContext:()=>context,toDataURL:()=>png})}})(root)
}
describe('public RMT species sprite',()=>{
 it('captures an already painted species canvas as a bounded PNG',()=>{expect(capture()).toBe(png)})
 it('does not emit a blank or tainted canvas',()=>{expect(capture({alpha:0})).toBeNull();expect(capture({tainted:true})).toBeNull()})
 it('rejects oversized, hidden or ambiguous surfaces',()=>{expect(capture({width:513})).toBeNull();expect(capture({hidden:true})).toBeNull();expect(capture({count:2})).toBeNull()})
})
