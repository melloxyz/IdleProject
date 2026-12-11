import {describe,it,expect} from 'vitest'
import {mkdtemp,readFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createPortableVerificationConsole,shouldCapturePortableVerification} from './portableVerificationOutput'

describe('Portable verification output',()=>{
  it('captures both console channels synchronously and refuses stale output files',async()=>{
    const root=await mkdtemp(join(tmpdir(),'ip-output-test-'))
    try{
      const output=createPortableVerificationConsole(root)
      try{
        output.console.log('fixture %s','report')
        output.console.error('fixture %s','error')
        expect(await readFile(join(root,'as2-portable-stdout.log'),'utf8')).toBe('fixture report\n')
        expect(await readFile(join(root,'as2-portable-stderr.log'),'utf8')).toBe('fixture error\n')
        expect(()=>createPortableVerificationConsole(root)).toThrow()
      }finally{output.close()}
    }finally{await rm(root,{recursive:true,force:true})}
  })

  it('enables capture only for a packaged full Portable verification',()=>{
    const full={packaged:true,portable:true,verifying:true,result:'1',specialPhase:false}
    expect(shouldCapturePortableVerification(full)).toBe(true)
    for(const options of [{packaged:false},{portable:false},{verifying:false},{result:undefined},{specialPhase:true}]){
      expect(shouldCapturePortableVerification({...full,...options})).toBe(false)
    }
  })
})
