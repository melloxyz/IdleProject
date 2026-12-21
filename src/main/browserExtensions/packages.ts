import { createHash, createPublicKey } from 'node:crypto'
import { lstat, mkdir, mkdtemp, open, realpath, readdir, rename, rmdir, unlink } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { browserExtensionLimits, parseDescriptor, parseDisclosure, parseManifest, parseScope, safePackagePath, type BrowserDescriptor, type BrowserManifest } from '@shared/browserExtensions/contract'
import { parseExtensionJson } from '@shared/extensions/manifest'
import { readBounded } from '@shared/workspaceStore'

const sha256 = (bytes: Uint8Array | string): string => createHash('sha256').update(bytes).digest('hex')
const reject = (): never => { throw new Error('Browser extension package rejected') }
const missing = (error:unknown):boolean => (error as NodeJS.ErrnoException)?.code === 'ENOENT'
type PackageFile = Readonly<{path:string;bytes:Buffer}>
type VerifiedPackage = Readonly<{descriptor:BrowserDescriptor;manifest:BrowserManifest;files:readonly PackageFile[]}>
function record(value:unknown, keys: readonly string[]):Record<string,unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return reject()
  const obj=value as Record<string,unknown>
  if (Object.keys(obj).length !== keys.length || keys.some(key=>!Object.hasOwn(obj,key))) return reject()
  return obj
}
function decodeBase64(value:unknown,max:number):Buffer {
  if (typeof value !== 'string' || value.length > Math.ceil(max/3)*4) return reject()
  const bytes=Buffer.from(value,'base64')
  if (bytes.length>max || bytes.toString('base64')!==value) return reject()
  return bytes
}
export function browserExtensionIdFromKey(value: string): string {
  const der=decodeBase64(value,4096)
  let key
  try {key=createPublicKey({key:der,type:'spki',format:'der'})}catch{return reject()}
  if (key.asymmetricKeyType!=='rsa' || (key.asymmetricKeyDetails?.modulusLength??0)<2048 ||
      !key.export({type:'spki',format:'der'}).equals(der)) return reject()
  return [...sha256(der).slice(0,32)].map(hex=>String.fromCharCode(97+parseInt(hex,16))).join('')
}
type PolicyInput = Pick<BrowserDescriptor,'id'|'gameId'|'scope'|'engineMajor'|'disclosure'>
// Version and raw package bytes are authenticated separately; grants bind to
// capability/scope/disclosure rather than a version string.
export function browserPolicyDigest(input:PolicyInput, manifest:BrowserManifest, allowLoopback=false):string {
  const scope=parseScope(input.scope,allowLoopback),disclosure=parseDisclosure(input.disclosure,allowLoopback)
  return sha256('IdleProject-BrowserExtensionPolicy/v1\0'+JSON.stringify({
    id:input.id,gameId:input.gameId,scope,engineMajor:input.engineMajor,
    permissions:[...manifest.permissions].sort(),scripts:[...manifest.scriptPolicy].sort(),disclosure
  }))
}
export function decodeBrowserPackage(bytes:Buffer, rawDescriptor:BrowserDescriptor, allowLoopback=false):VerifiedPackage {
  const descriptor=parseDescriptor(rawDescriptor,allowLoopback)
  if (!Buffer.isBuffer(bytes)||bytes.length!==descriptor.bytes||bytes.length>browserExtensionLimits.bundleBytes||sha256(bytes)!==descriptor.digest) return reject()
  let json:unknown
  try{json=parseExtensionJson(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes),browserExtensionLimits.bundleBytes,20_000)}catch{return reject()}
  const obj=record(json,['schemaVersion','files'])
  if(obj.schemaVersion!==1||!Array.isArray(obj.files)||obj.files.length<2||obj.files.length>browserExtensionLimits.files)return reject()
  const names=new Map<string,{path:string;directory:boolean}>(),files:PackageFile[]=[]
  let total=0
  for(const value of obj.files){
    const file=record(value,['path','data']),path=file.path
    if(!safePackagePath(path)||path.split('/').some(part=>part.toLowerCase()==='_metadata'))return reject()
    const parts=path.split('/')
    for(let i=1;i<=parts.length;i++){
      const prefix=parts.slice(0,i).join('/'),directory=i<parts.length,k=prefix.toLowerCase(),prior=names.get(k)
      if(prior&&(prior.path!==prefix||prior.directory!==directory||!directory))return reject()
      if(!prior)names.set(k,{path:prefix,directory})
    }
    const decoded=decodeBase64(file.data,browserExtensionLimits.fileBytes)
    total+=decoded.length
    if(total>browserExtensionLimits.decodedBytes)return reject()
    files.push({path,bytes:decoded})
  }
  const manifestFile=files.find(file=>file.path==='manifest.json')
  if(!manifestFile||manifestFile.bytes.length>browserExtensionLimits.manifestBytes)return reject()
  let manifest:BrowserManifest
  try{manifest=parseManifest(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(manifestFile.bytes),descriptor.scope)}catch{return reject()}
  if(browserExtensionIdFromKey(manifest.key)!==descriptor.id||manifest.version!==descriptor.version||
    browserPolicyDigest(descriptor,manifest,allowLoopback)!==descriptor.policyDigest||
    manifest.files.some(path=>!files.some(file=>file.path===path)))return reject()
  return {descriptor,manifest,files}
}
function samePath(a:string,b:string):boolean {
  return process.platform==='win32'?resolve(a).toLowerCase()===resolve(b).toLowerCase():resolve(a)===resolve(b)
}
function bound(path:string):void {
  // Short, conservative cross-platform absolute path budget; never change OS policy.
  if(path.length>240)return reject()
}
async function exactDirectory(path:string):Promise<void>{
  bound(path)
  const stat=await lstat(path)
  if(!stat.isDirectory()||stat.isSymbolicLink()||!samePath(await realpath(path),path))return reject()
}
async function exists(path:string):Promise<boolean>{try{await lstat(path);return true}catch(e){if(missing(e))return false;throw e}}
async function exactFile(path:string,max:number):Promise<Buffer>{
  bound(path)
  const prior=await lstat(path)
  if(!prior.isFile()||prior.isSymbolicLink()||prior.nlink!==1||prior.size>max||!samePath(await realpath(path),path))return reject()
  const bytes=await readBounded(path,max)
  const after=await lstat(path)
  if(!after.isFile()||after.isSymbolicLink()||after.nlink!==1||prior.dev!==after.dev||prior.ino!==after.ino||
    prior.size!==after.size||prior.mtimeMs!==after.mtimeMs||bytes.length!==after.size)return reject()
  return bytes
}
function packageLocation(root:string,descriptor:BrowserDescriptor):string{
  const base=resolve(root),path=join(base,descriptor.digest)
  bound(base);bound(path);return path
}
async function verifyTree(path:string, verified:VerifiedPackage):Promise<string>{
  await exactDirectory(path)
  const entries=await readdir(path)
  if(entries.length!==2||!entries.includes('bundle.json')||!entries.includes('files'))return reject()
  const tree=join(path,'files')
  await exactDirectory(tree)
  const expectedFiles=new Map(verified.files.map(file=>[file.path,file.bytes])),expectedDirs=new Set<string>()
  for(const {path:relative} of verified.files){
    const parts=relative.split('/')
    for(let i=1;i<parts.length;i++)expectedDirs.add(parts.slice(0,i).join('/'))
  }
  const visit=async (dir:string,prefix:string):Promise<void>=>{
    await exactDirectory(dir)
    for(const name of await readdir(dir)){
      const relative=prefix?prefix+'/'+name:name,full=join(dir,name)
      if(expectedDirs.has(relative)){expectedDirs.delete(relative);await visit(full,relative);continue}
      const expected=expectedFiles.get(relative)
      if(!expected)return reject()
      const actual=await exactFile(full,browserExtensionLimits.fileBytes)
      if(!expected.equals(actual))return reject()
      expectedFiles.delete(relative)
    }
  }
  await visit(tree,'')
  if(expectedFiles.size||expectedDirs.size)return reject()
  return tree
}
export async function verifyBrowserPackage(root:string,rawDescriptor:BrowserDescriptor,allowLoopback=false):Promise<string>{
  const descriptor=parseDescriptor(rawDescriptor,allowLoopback),base=resolve(root)
  await exactDirectory(base)
  const path=packageLocation(base,descriptor)
  await exactDirectory(path)
  const bytes=await exactFile(join(path,'bundle.json'),browserExtensionLimits.bundleBytes)
  return verifyTree(path,decodeBrowserPackage(bytes,descriptor,allowLoopback))
}
/** Garbage collect only an exact signed-owned immutable tree. Unknown,
 * damaged, and externally modified trees are never recursively deleted. */
export async function removeVerifiedBrowserPackage(root:string,raw:BrowserDescriptor,allowed:()=>boolean,allowLoopback=false):Promise<boolean>{
  const d=parseDescriptor(raw,allowLoopback),base=resolve(root),path=packageLocation(base,d)
  await exactDirectory(base)
  if(!await exists(path)||!allowed())return false
  await exactDirectory(path)
  const bundle=await exactFile(join(path,'bundle.json'),browserExtensionLimits.bundleBytes)
  const verified=decodeBrowserPackage(bundle,d,allowLoopback)
  await verifyTree(path,verified)
  if(!allowed())return false
  const garbage=await mkdtemp(join(base,'gc-')),target=join(garbage,'payload')
  let moved=false
  try{
    await exactDirectory(garbage)
    for(const file of verified.files)bound(join(target,'files',file.path))
    await exactDirectory(base);await exactDirectory(path)
    if(!allowed())return false
    await rename(path,target);moved=true
    // Reverify in the unique owned quarantine before deleting individual paths.
    if(!(await exactFile(join(target,'bundle.json'),browserExtensionLimits.bundleBytes)).equals(bundle))return reject()
    await verifyTree(target,verified)
    const tree=join(target,'files'),dirs=new Set<string>([tree])
    for(const file of verified.files){
      let parent=tree
      await exactDirectory(target);await exactDirectory(tree)
      for(const part of file.path.split('/').slice(0,-1)){
        parent=join(parent,part);await exactDirectory(parent);dirs.add(parent)
      }
      const full=join(tree,file.path)
      if(!(await exactFile(full,browserExtensionLimits.fileBytes)).equals(file.bytes))return reject()
      await unlink(full)
    }
    for(const dir of [...dirs].sort((a,b)=>b.length-a.length)){await exactDirectory(dir);await rmdir(dir)}
    await exactDirectory(target)
    if(!(await exactFile(join(target,'bundle.json'),browserExtensionLimits.bundleBytes)).equals(bundle))return reject()
    await unlink(join(target,'bundle.json'));await rmdir(target)
    moved=false;return true
  }finally{
    // On any partial failure the unique quarantine is preserved, not retried.
    if(!moved){await exactDirectory(garbage);await rmdir(garbage)}
  }
}
async function writeNew(path:string,bytes:Buffer):Promise<void>{
  bound(path)
  const handle=await open(path,'wx',0o600)
  try{await handle.writeFile(bytes);await handle.sync()}finally{await handle.close()}
}
// root must be a trusted app-owned directory, never a renderer-provided path.
// A failure leaves the unique staging directory unreferenced for safe recovery;
// no directory is overwritten or recursively deleted.
export async function stageBrowserPackage(root:string,bytes:Buffer,rawDescriptor:BrowserDescriptor,allowLoopback=false):Promise<string>{
  const verified=decodeBrowserPackage(bytes,rawDescriptor,allowLoopback),descriptor=verified.descriptor
  const base=resolve(root)
  await exactDirectory(base)
  const target=packageLocation(base,descriptor)
  if(await exists(target))return verifyBrowserPackage(base,descriptor,allowLoopback)
  // Validate both final and temporary path budgets before creating files.
  for(const file of verified.files){bound(join(target,'files',file.path));bound(join(base,'stage-XXXXXX','files',file.path))}
  const staged=await mkdtemp(join(base,'stage-')),tree=join(staged,'files')
  await exactDirectory(staged)
  await mkdir(tree)
  await exactDirectory(tree)
  await writeNew(join(staged,'bundle.json'),bytes)
  for(const file of verified.files){
    const parts=file.path.split('/')
    let dir=tree
    for(const part of parts.slice(0,-1)){
      dir=join(dir,part)
      if(!await exists(dir))await mkdir(dir)
      await exactDirectory(dir)
    }
    await writeNew(join(dir,parts[parts.length-1]),file.bytes)
  }
  // Re-read the anchored bundle and exact unpacked tree before promotion.
  const stagedBundle=await exactFile(join(staged,'bundle.json'),browserExtensionLimits.bundleBytes)
  await verifyTree(staged,decodeBrowserPackage(stagedBundle,descriptor,allowLoopback))
  if(await exists(target))return reject()
  await rename(staged,target)
  return verifyBrowserPackage(base,descriptor,allowLoopback)
}
