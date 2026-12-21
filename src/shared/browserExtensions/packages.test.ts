import { createHash, generateKeyPairSync } from 'node:crypto'
import { mkdtemp, readFile, writeFile, rm, mkdir, link, readdir, rename, unlink, realpath, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { parseManifest, parseScope, type BrowserDescriptor } from './contract'
import { browserExtensionIdFromKey, browserPolicyDigest, decodeBrowserPackage, stageBrowserPackage, verifyBrowserPackage, removeVerifiedBrowserPackage } from '../../main/browserExtensions/packages'

vi.mock('node:fs/promises', async importOriginal=>{
  const actual=await importOriginal<typeof import('node:fs/promises')>()
  return {...actual,rename:vi.fn(actual.rename),unlink:vi.fn(actual.unlink)}
})
const key = generateKeyPairSync('rsa', { modulusLength: 2048 }).publicKey.export({type:'spki',format:'der'}).toString('base64')
const scope = parseScope({origin:'https://fixture.example',paths:['/*']})
const manifest = {manifest_version:3,name:'Fixture',version:'1.0.0',key,content_scripts:[{matches:['https://fixture.example/*'],js:['fixture.js'],run_at:'document_start',world:'MAIN'}]}
const disclosure = {status:'identified' as const, transfers:[{endpoint:'https://metrics.example/report',categories:['synthetic metrics']}]}
const encode = (body: unknown) => Buffer.from(JSON.stringify(body))
const hash = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex')
const entry = (path: string, data: Buffer|string) => ({path,data:Buffer.from(data).toString('base64')})
const files = [entry('manifest.json',encode(manifest)), entry('fixture.js','// harmless fixture'),entry('assets/data.json','{}')]
const bundle = (entries = files) => encode({schemaVersion:1,files:entries})
const descriptor = (bytes: Buffer, patch: Partial<BrowserDescriptor> = {}): BrowserDescriptor => ({
  id:browserExtensionIdFromKey(key),gameId:'fixture',scope,version:manifest.version,digest:hash(bytes),bytes:bytes.length,engineMajor:45,
  policyDigest:browserPolicyDigest({id:browserExtensionIdFromKey(key),gameId:'fixture',scope,engineMajor:45,disclosure},parseManifest(JSON.stringify(manifest),scope)),disclosure,...patch
})
const roots:string[]=[]
async function root(){const dir=await mkdtemp(join(tmpdir(),'be1-pkg-'));roots.push(dir);return dir}
afterEach(async()=>{for(const dir of roots.splice(0))await rm(dir,{recursive:true,force:true})})

describe('browser extension exact package verification',()=>{
  it('derives a stable Chromium ID from the exact DER public key and binds bytes, identity, version and policy',()=>{
    const digest=hash(Buffer.from(key,'base64')).slice(0,32)
    const expected=[...digest].map(c=>String.fromCharCode(97+parseInt(c,16))).join('')
    expect(browserExtensionIdFromKey(key)).toBe(expected)
    expect(()=>browserExtensionIdFromKey('AQIDBA==')).toThrow()
    const bytes=bundle()
    expect(decodeBrowserPackage(bytes,descriptor(bytes)).manifest.version).toBe('1.0.0')
    for(const patch of [{id:'a'.repeat(32)},{version:'1.0.1'},{digest:'b'.repeat(64)},{bytes:1},{policyDigest:'c'.repeat(64)}]) expect(()=>decodeBrowserPackage(bytes,descriptor(bytes,patch))).toThrow()
    expect(()=>decodeBrowserPackage(bytes,descriptor(bytes,{disclosure:{status:'none-identified',transfers:[]}}))).toThrow()
  })
  it('rejects traversal, aliases, directory conflicts, missing resources and malformed encodings before writing',()=>{
    for(const entries of [
      [...files,entry('../bad.js','bad')], [...files,entry('Fixture.js','alias')],
      [...files,entry('Assets/a.js','alias')],[...files,entry('fixture.js/a.js','conflict')],
      [...files,entry('_metadata/b.json','bad')], [...files,entry('a/NUL.js','bad')],
      files.filter(f=>f.path!=='fixture.js'), files.filter(f=>f.path!=='manifest.json'),
      [...files,{path:'bad.js',data:'YQ'}], [...files,{path:'bad.js',data:'YQ==',extra:true}],
    ]) {const bytes=bundle(entries);expect(()=>decodeBrowserPackage(bytes,descriptor(bytes))).toThrow()}
    const duplicate=Buffer.from('{"schemaVersion":1,"schemaVersion":1,"files":[]}')
    expect(()=>decodeBrowserPackage(duplicate,descriptor(duplicate))).toThrow()
  })
  it('preserves exact files, verifies immutable staging and rechecks before activation',async()=>{
    const dir=await root(), bytes=bundle(), d=descriptor(bytes)
    const path=await stageBrowserPackage(dir,bytes,d)
    expect(await readFile(join(path,'fixture.js'),'utf8')).toBe('// harmless fixture')
    expect(await stageBrowserPackage(dir,bytes,d)).toBe(path)
    expect(await verifyBrowserPackage(dir,d)).toBe(path)
    expect(await readdir(dir)).toEqual([d.digest])
    await writeFile(join(path,'fixture.js'),'tampered')
    await expect(verifyBrowserPackage(dir,d)).rejects.toThrow()
    await expect(stageBrowserPackage(dir,bytes,d)).rejects.toThrow()
    expect(await readFile(join(path,'fixture.js'),'utf8')).toBe('tampered')
  })
  it('rejects unexpected directories, files and hard-linked assets',async()=>{
    const dir=await root(),bytes=bundle(),d=descriptor(bytes)
    const path=await stageBrowserPackage(dir,bytes,d)
    await mkdir(join(path,'unexpected'))
    await expect(verifyBrowserPackage(dir,d)).rejects.toThrow()
    await rm(join(path,'unexpected'),{recursive:true})
    await writeFile(join(path,'extra.js'),'unreviewed')
    await expect(verifyBrowserPackage(dir,d)).rejects.toThrow()
    await rm(join(path,'extra.js'))
    await link(join(path,'fixture.js'),join(dir,'linked.js'))
    await expect(verifyBrowserPackage(dir,d)).rejects.toThrow()
  })
  it('requires a canonical package root and rejects a real directory alias',async()=>{
    const dir=await realpath(await root()),bytes=bundle(),d=descriptor(bytes)
    const target=join(dir,'real'),alias=join(dir,'alias')
    await mkdir(target)
    await symlink(target,alias,process.platform==='win32'?'junction':'dir')
    await expect(stageBrowserPackage(alias,bytes,d)).rejects.toThrow()
    expect(await readdir(target)).toEqual([])
    const path=await stageBrowserPackage(target,bytes,d)
    expect(await verifyBrowserPackage(target,d)).toBe(path)
    await expect(verifyBrowserPackage(alias,d)).rejects.toThrow()
  })
  it('rejects real on-disk case mismatches and roots over the existing absolute path budget',async()=>{
    const dir=await realpath(await root()),bytes=bundle(),d=descriptor(bytes)
    const path=await stageBrowserPackage(dir,bytes,d)
    await rename(join(path,'fixture.js'),join(path,'temporary.js'))
    await rename(join(path,'temporary.js'),join(path,'Fixture.js'))
    expect(await readdir(path)).toContain('Fixture.js')
    await expect(verifyBrowserPackage(dir,d)).rejects.toThrow()
    const long=join(dir,'x'.repeat(241-dir.length-1))
    expect(long.length).toBe(241)
    await mkdir(long)
    await expect(stageBrowserPackage(long,bytes,d)).rejects.toThrow()
    expect(await readdir(long)).toEqual([])
  })
  it('preserves the entire unique quarantine if new content appears after the real rename',async()=>{
    const dir=await root(),bytes=bundle(),d=descriptor(bytes)
    await stageBrowserPackage(dir,bytes,d)
    const actual=await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises')
    vi.mocked(rename).mockImplementationOnce(async(from,to)=>{
      await actual.rename(from,to)
      if(typeof to!=='string')throw Error('fixture destination')
      await writeFile(join(to,'files','unreviewed.js'),'synthetic sentinel')
    })
    await expect(removeVerifiedBrowserPackage(dir,d,()=>true)).rejects.toThrow()
    const entries=await readdir(dir)
    expect(entries).toHaveLength(1)
    expect(entries[0]).toMatch(/^gc-/)
    const quarantined=join(dir,entries[0],'payload')
    expect(await readFile(join(quarantined,'bundle.json'))).toEqual(bytes)
    expect(await readFile(join(quarantined,'files','fixture.js'),'utf8')).toBe('// harmless fixture')
    expect(await readFile(join(quarantined,'files','unreviewed.js'),'utf8')).toBe('synthetic sentinel')
    expect(await removeVerifiedBrowserPackage(dir,d,()=>true)).toBe(false)
    expect(await readdir(dir)).toEqual(entries)
  })
  it('retains partial quarantine and never recursively cleans after an actual unlink followed by a fault',async()=>{
    const dir=await root(),bytes=bundle(),d=descriptor(bytes)
    await stageBrowserPackage(dir,bytes,d)
    await mkdir(join(dir,'unrelated'))
    await writeFile(join(dir,'unrelated','sentinel.txt'),'untouched')
    const actual=await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises')
    vi.mocked(unlink).mockImplementationOnce(actual.unlink).mockRejectedValueOnce(new Error('Synthetic unlink fault'))
    await expect(removeVerifiedBrowserPackage(dir,d,()=>true)).rejects.toThrow('Synthetic unlink fault')
    const entries=await readdir(dir),garbage=entries.find(name=>name.startsWith('gc-'))
    expect(garbage).toBeDefined()
    const quarantined=join(dir,garbage!,'payload')
    await expect(readFile(join(quarantined,'files','manifest.json'))).rejects.toMatchObject({code:'ENOENT'})
    expect(await readFile(join(quarantined,'files','fixture.js'),'utf8')).toBe('// harmless fixture')
    expect(await readFile(join(quarantined,'bundle.json'))).toEqual(bytes)
    expect(await readFile(join(dir,'unrelated','sentinel.txt'),'utf8')).toBe('untouched')
    expect(await removeVerifiedBrowserPackage(dir,d,()=>true)).toBe(false)
  })
  it('does not stage malformed packages or overwrite a conflicting digest path',async()=>{
    const dir=await root(),bytes=bundle(),d=descriptor(bytes)
    await expect(stageBrowserPackage(dir,bytes,digestMismatch(d))).rejects.toThrow()
    expect(await readdir(dir)).toEqual([])
    await mkdir(join(dir,d.digest))
    await expect(stageBrowserPackage(dir,bytes,d)).rejects.toThrow()
    expect(await readdir(join(dir,d.digest))).toEqual([])
  })
})
function digestMismatch(d:BrowserDescriptor):BrowserDescriptor{return {...d,digest:'c'.repeat(64)}}
