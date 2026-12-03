import { describe, expect, it } from 'vitest'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
const version: string=JSON.parse(readFileSync('package.json','utf8')).version
const call=(mode:string,value:string)=>execFileSync(process.execPath,['scripts/release-assets.mjs',mode,value],{encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim()
describe('release version contract',()=>{
  it('accepts only the exact package tag',()=>{
    expect(call('tag','v'+version)).toContain('v'+version)
    expect(()=>call('tag','v999.0.0')).toThrow()
  })
  it.each(['0.1.2-beta.1','1.0.0-rc.1','2.1.0-beta.2'])('classifies %s as prerelease',v=>expect(call('channel',v)).toBe('prerelease'))
  it.each(['0.1.0','0.2.3','1.0.0','2.3.4'])('classifies %s as stable',v=>expect(call('channel',v)).toBe('stable'))
  it.each(['01.0.0','v1.0.0','1.0','1.0.0-','1.0.0-01'])('rejects invalid version %s',v=>expect(()=>call('channel',v)).toThrow())
})
