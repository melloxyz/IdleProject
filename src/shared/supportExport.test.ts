import {afterEach,beforeEach,describe,expect,it} from 'vitest'
import {mkdtemp,mkdir,readFile,rm,symlink} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {saveReviewedSupportFile} from '../main/supportExport'
let root:string,profile:string
beforeEach(async()=>{root=await mkdtemp(join(tmpdir(),'idle-f3-save-'));profile=join(root,'profile');await mkdir(profile)})
afterEach(async()=>{await rm(root,{recursive:true,force:true})})
describe('F3 exclusive reviewed file export',()=>{
  it('writes exact UTF-8 bytes once and never overwrites an existing file',async()=>{
    const path=join(root,'report.json'),content='{"summary":"Olá"}\n'
    expect(await saveReviewedSupportFile(path,profile,content,'json',()=>true)).toBe('saved')
    expect(await readFile(path,'utf8')).toBe(content)
    expect(await saveReviewedSupportFile(path,profile,'changed','json',()=>true)).toBe('failed')
    expect(await readFile(path,'utf8')).toBe(content)
  })
  it('rejects protected profile descendants, unexpected extensions and oversized payloads',async()=>{
    const internal=join(profile,'nested');await mkdir(internal)
    for(const path of [join(profile,'report.txt'),join(internal,'report.txt'),join(root,'report.html')])
      expect(await saveReviewedSupportFile(path,profile,'safe','text',()=>true)).toBe('failed')
    expect(await saveReviewedSupportFile(join(root,'big.txt'),profile,'x'.repeat(65537),'text',()=>true)).toBe('failed')
  })
  it('rejects a junction or symlink into the protected profile',async()=>{
    const alias=join(root,'alias')
    await symlink(profile,alias,process.platform==='win32'?'junction':'dir')
    expect(await saveReviewedSupportFile(join(alias,'report.txt'),profile,'safe','text',()=>true)).toBe('failed')
  })
  it('never writes after cancellation or invalidation',async()=>{
    const path=join(root,'report.txt')
    expect(await saveReviewedSupportFile(path,profile,'safe','text',()=>false)).toBe('cancelled')
    await expect(readFile(path)).rejects.toThrow()
  })
})
