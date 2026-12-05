import {describe,it,expect} from 'vitest'
import {parseDynamicDashboard,refreshMs} from './dynamicDashboard'
import {buildLocalExtension} from '../../sdk/extensionSdk'
import {join} from 'node:path'
const spec={version:1,provider:'pokeidle.hunt.v1',metrics:['trainer','pokemon','profit','kills','captures'],intervals:[1000,5000],defaultInterval:5000}
describe('SDK dynamic dashboard',()=>{
 it('accepts a bounded declarative layout and only permitted refresh intervals',()=>{
  expect(parseDynamicDashboard(JSON.stringify(spec))).toEqual(spec)
  expect(refreshMs(1000)).toBe(1000);expect(refreshMs(5000)).toBe(5000)
  expect(refreshMs(999)).toBeNull();expect(refreshMs('1000')).toBeNull()
  for(const bad of [{...spec,script:'alert(1)'},{...spec,metrics:['trainer','trainer']},{...spec,provider:'custom'},{...spec,intervals:[100]},{...spec,defaultInterval:1000},{...spec,metrics:['token']}])expect(parseDynamicDashboard(JSON.stringify(bad))).toBeNull()
 })
 it('builds the separately versioned Companion using the actual SDK',async()=>{
  const pkg=await buildLocalExtension(join(process.cwd(),'extensions','pokeidle-companion'),'0.4.15')
  expect(pkg.manifest.id).toBe('idleproject.pokeidle')
  expect(pkg.manifest.version).toBe('0.3.1')
  expect(pkg.digest).toBe('ce48646a98657c0f7a783819aed3eff4dd1cd57208c01fe043efa4cb9d529104')
  expect(pkg.manifest.files.map(f=>f.path)).toEqual(['dashboard.json'])
  expect(pkg.manifest.permissions).toEqual(expect.arrayContaining(['panel.render','game.state.read']))
 })
})