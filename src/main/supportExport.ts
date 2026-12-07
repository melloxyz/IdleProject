import {lstat,realpath,writeFile} from 'node:fs/promises'
import {basename,dirname,isAbsolute,join,relative,sep,extname} from 'node:path'
import {REPORT_LIMITS} from '@shared/supportBundle'
import type {SupportFormat} from '@shared/supportReview'

/** Only the native dialog supplies this path. Never overwrite or write inside app user data. */
export async function saveReviewedSupportFile(path:string,profile:string,content:string,format:SupportFormat,allowed:()=>boolean):Promise<'saved'|'cancelled'|'failed'>{
  if(!allowed())return 'cancelled'
  if(!isAbsolute(path)||!isAbsolute(profile)||(format!=='json'&&format!=='text')||Buffer.byteLength(content,'utf8')>REPORT_LIMITS.bytes||!content.length)return 'failed'
  const name=basename(path)
  const suffix=format==='json'?'.json':'.txt'
  if(extname(name).toLowerCase()!==suffix||/[<>:"/\\|?*]/.test(name)||name.endsWith(' ')||name.endsWith('.'))return 'failed'
  if(process.platform==='win32'&&/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name))return 'failed'
  try{
    const canonicalProfile=await realpath(profile),parent=await realpath(dirname(path))
    const delta=relative(canonicalProfile,parent)
    if(delta===''||!isAbsolute(delta)&&delta!=='..'&&!delta.startsWith('..'+sep))return 'failed'
    const stat=await lstat(parent,{bigint:true})
    if(!stat.isDirectory()||stat.isSymbolicLink()||stat.ino===0n)return 'failed'
    const after=await lstat(parent,{bigint:true})
    if(!after.isDirectory()||stat.dev!==after.dev||stat.ino!==after.ino||relative(parent,await realpath(parent))!=='')return 'failed'
    if(!allowed())return 'cancelled'
    // Exclusive creation protects existing files (including existing symlink destinations).
    // OS write failures can leave a partial new report; never remove an arbitrary selected path.
    await writeFile(join(parent,name),content,{encoding:'utf8',flag:'wx',mode:0o600})
    return 'saved'
  }catch{return 'failed'}
}
