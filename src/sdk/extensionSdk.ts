import { lstat, open, realpath, rm } from 'node:fs/promises'
import { extname, join, resolve, relative, isAbsolute, sep } from 'node:path'
import { extensionLimits, isExtensionResourcePath, parseExtensionJson } from '../shared/extensions/manifest'
import { parseStaticPanel } from '../shared/extensions/center'
import { decodeUtf8, digestBytes, exactRecord, inspectPackageText, inspectLocalPackage, readRegularFile, type LocalPackage } from '../main/extensions/localPackage'

// Local developer tooling; never imported by production app.
async function resource(root:string,path:string,max:number):Promise<Buffer>{
  const parts=path.split('/')
  let current=root
  for(const part of parts.slice(0,-1)){
    current=join(current,part)
    const info=await lstat(current)
    if(!info.isDirectory()||info.isSymbolicLink())throw new Error('invalid-source-directory')
  }
  current=join(current,parts.at(-1)!)
  const actual=await realpath(current)
  const rel=relative(root,actual)
  if(rel==='..'||rel.startsWith('..'+sep)||isAbsolute(rel))throw new Error('resource-outside-source')
  return readRegularFile(current,max)
}
export async function buildLocalExtension(source:string,host:string):Promise<LocalPackage>{
  const root=await realpath(resolve(source))
  if(!(await lstat(root)).isDirectory())throw new Error('invalid-source-directory')
  const spec=exactRecord(parseExtensionJson(decodeUtf8(await resource(root,'extension.json',extensionLimits.manifestBytes)),extensionLimits.manifestBytes),
    ['schemaVersion','id','version','engine','name','description','scope','permissions','resources'])
  const paths=spec.resources
  if(!Array.isArray(paths)||paths.length>extensionLimits.files||!paths.every(isExtensionResourcePath)||new Set(paths).size!==paths.length)throw new Error('invalid-resource-list')
  const files:{path:string;size:number;sha256:string}[]=[]
  const entries:{path:string;base64:string}[]=[]
  let total=0
  for(const path of [...paths].sort()){
    const bytes=await resource(root,path,extensionLimits.resourceBytes)
    total+=bytes.length
    if(total>extensionLimits.packageBytes)throw new Error('package-limit')
    if(path==='panel.json'&&!parseStaticPanel(decodeUtf8(bytes)))throw new Error('invalid-static-panel')
    files.push({path,size:bytes.length,sha256:digestBytes(bytes)})
    entries.push({path,base64:bytes.toString('base64')})
  }
  const {resources:_resources,...metadata}=spec
  void _resources
  const manifest=JSON.stringify({...metadata,files})
  const text=JSON.stringify({format:1,entries:[{path:'manifest.json',base64:Buffer.from(manifest).toString('base64')},...entries]})
  return inspectPackageText(text,host)
}
export async function packLocalExtension(source:string,output:string,host:string):Promise<LocalPackage>{
  if(extname(output)!=='.idleext')throw new Error('invalid-output-suffix')
  const pkg=await buildLocalExtension(source,host)
  const file=await open(output,'wx',0o600)
  try{await file.writeFile(pkg.text,'utf8');await file.sync()}
  catch(error){await file.close();await rm(output,{force:true});throw error}
  await file.close()
  return pkg
}
export async function verifyLocalExtension(path:string,host:string):Promise<LocalPackage>{
  if(extname(path)!=='.idleext')throw new Error('invalid-package-suffix')
  return inspectLocalPackage(path,host)
}
