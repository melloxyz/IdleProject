import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdtemp, mkdir, writeFile, readFile, rm, symlink } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { buildLocalExtension, packLocalExtension, verifyLocalExtension } from '../../sdk/extensionSdk'
import { inspectPackageText } from '../../main/extensions/localPackage'

const spec=()=>({schemaVersion:1,id:'example.hello',version:'1.0.0',engine:'>=0.4.0 <1.0.0',name:{en:'Hello'},description:{en:'Static example'},scope:{kind:'universal'},permissions:['panel.render'],resources:['panel.json']})
let root:string, source:string, output:string
beforeEach(async()=>{
  root=await mkdtemp(join(tmpdir(),'idleproject-sdk-'))
  source=join(root,'source');output=join(root,'example.idleext')
  await mkdir(source)
  await writeFile(join(source,'extension.json'),JSON.stringify(spec()))
  await writeFile(join(source,'panel.json'),JSON.stringify({title:'Hello',text:'Static text'}))
})
afterEach(async()=>{await rm(root,{recursive:true,force:true})})
describe('native extension SDK',()=>{
  it('builds deterministic exact validated bytes, ignores unlisted files and verifies output',async()=>{
    await writeFile(join(source,'unlisted.txt'),'not packaged')
    const a=await buildLocalExtension(source,'0.4.6')
    const b=await buildLocalExtension(source,'0.4.6')
    expect(a.text).toBe(b.text)
    expect(a.manifest.files.map(f=>f.path)).toEqual(['panel.json'])
    expect(inspectPackageText(a.text,'0.4.6').digest).toBe(a.digest)
    await packLocalExtension(source,output,'0.4.6')
    expect((await verifyLocalExtension(output,'0.4.6')).digest).toBe(a.digest)
    const bytes=await readFile(output)
    await expect(packLocalExtension(source,output,'0.4.6')).rejects.toThrow()
    expect(await readFile(output)).toEqual(bytes)
  })
  it('rejects malformed, incompatible, traversal and duplicate specs',async()=>{
    for(const change of [{resources:['../secret.json']},{resources:['panel.json','panel.json']},{permissions:['game.state.write']},{engine:'>=2.0.0 <3.0.0'},{entry:'index.js'},{resources:['manifest.json']}]) {
      await writeFile(join(source,'extension.json'),JSON.stringify({...spec(),...change}))
      await expect(buildLocalExtension(source,'0.4.6')).rejects.toThrow()
    }
  })
  it('rejects invalid panel, executable resource and oversized input',async()=>{
    await writeFile(join(source,'panel.json'),'{"title":"Hello","text":"x","html":"<script>"}')
    await expect(buildLocalExtension(source,'0.4.6')).rejects.toThrow()
    await writeFile(join(source,'panel.json'),' '.repeat(262145))
    await expect(buildLocalExtension(source,'0.4.6')).rejects.toThrow()
    await writeFile(join(source,'extension.json'),JSON.stringify({...spec(),resources:['code.js']}))
    await expect(buildLocalExtension(source,'0.4.6')).rejects.toThrow()
  })
  it('rejects symlinked resources and unsafe output suffix',async()=>{
    await expect(packLocalExtension(source,join(root,'example.json'),'0.4.6')).rejects.toThrow()
    if(process.platform!=='win32'){
      await rm(join(source,'panel.json'))
      await writeFile(join(root,'external.json'),'{"title":"x","text":"y"}')
      await symlink(join(root,'external.json'),join(source,'panel.json'))
      await expect(buildLocalExtension(source,'0.4.6')).rejects.toThrow()
    }
  })
  it('rejects tampering and incompatible hosts during verification',async()=>{
    await packLocalExtension(source,output,'0.4.6')
    await expect(verifyLocalExtension(output,'2.0.0')).rejects.toThrow()
    const raw=JSON.parse(await readFile(output,'utf8'))
    raw.entries[1].base64=Buffer.from('{"title":"tampered","text":"x"}').toString('base64')
    await writeFile(output,JSON.stringify(raw))
    await expect(verifyLocalExtension(output,'0.4.6')).rejects.toThrow()
  })
})
