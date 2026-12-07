import { constants, type BigIntStats } from 'node:fs'
import { lstat, open, realpath } from 'node:fs/promises'
import { isAbsolute, join, relative } from 'node:path'
import { collectReportEvents, scanReportEvents, REPORT_LIMITS } from '@shared/supportBundle'

const FILE_LIMIT=1024*1024
const NAMES=['events.previous.jsonl','events.jsonl'] as const
export type SupportDiagnosticsResult={status:'ready'|'empty'|'partial'|'unavailable';events:ReturnType<typeof collectReportEvents>}
const unavailable=():SupportDiagnosticsResult=>({status:'unavailable',events:[]})
const empty=():SupportDiagnosticsResult=>({status:'empty',events:[]})
const missing=(e:unknown)=> (e as NodeJS.ErrnoException)?.code==='ENOENT'
const samePath=(a:string,b:string)=>relative(a,b)===''
const identity=(a:BigIntStats,b:BigIntStats)=>a.dev===b.dev&&a.ino===b.ino&&a.ino!==0n
const fileIdentity=(a:BigIntStats,b:BigIntStats)=>identity(a,b)&&a.isFile()&&b.isFile()&&a.nlink===1n&&b.nlink===1n&&a.size===b.size&&a.mtimeNs===b.mtimeNs&&a.ctimeNs===b.ctimeNs
type FileState={kind:'missing'}|{kind:'unsafe'}|{kind:'file';stat:BigIntStats}
async function inspect(path:string):Promise<FileState>{
  try{
    const stat=await lstat(path,{bigint:true})
    if(!stat.isFile()||stat.isSymbolicLink()||stat.nlink!==1n||stat.ino===0n||stat.size>BigInt(FILE_LIMIT)||!samePath(path,await realpath(path)))return {kind:'unsafe'}
    return {kind:'file',stat}
  }catch(error){return {kind:missing(error)?'missing':'unsafe'}}
}
function unchanged(a:FileState,b:FileState):boolean{
  return a.kind===b.kind&&(a.kind!=='file'||b.kind==='file'&&fileIdentity(a.stat,b.stat))
}
async function readFixed(path:string,state:Extract<FileState,{kind:'file'}>):Promise<Buffer|null>{
  const flags=constants.O_RDONLY|(process.platform==='win32'?0:constants.O_NOFOLLOW|constants.O_NONBLOCK)
  try{
    const file=await open(path,flags)
    try{
      if(!fileIdentity(state.stat,await file.stat({bigint:true}))||!unchanged(state,await inspect(path)))return null
      const bytes=Buffer.alloc(Number(state.stat.size))
      let offset=0
      while(offset<bytes.length){
        const {bytesRead}=await file.read(bytes,offset,bytes.length-offset,offset)
        if(bytesRead===0)return null
        offset+=bytesRead
      }
      return fileIdentity(state.stat,await file.stat({bigint:true}))&&unchanged(state,await inspect(path))?bytes:null
    }finally{await file.close()}
  }catch{return null}
}
/** Never expose incomplete records, invalid UTF-8, raw text or paths to the caller. */
function* completeLines(bytes:Buffer,markDiscarded:()=>void):Generator<string>{
  const decoder=new TextDecoder('utf-8',{fatal:true})
  let start=0
  for(let i=0;i<bytes.length;i++){
    if(bytes[i]!==10)continue
    const count=i-start+1
    if(count<=REPORT_LIMITS.lineBytes){
      try{const line=decoder.decode(bytes.subarray(start,i));if(line.trim())yield line}catch{markDiscarded()}
    }else markDiscarded()
    start=i+1
  }
  if(start!==bytes.length)markDiscarded()
}
/** Trusted main-only profile path. Two attempts handle rotation without merging mismatched snapshots.
 * Node's portable API detects symlinks/junctions and identity changes, but does not offer
 * an atomic openat-style containment guarantee on Windows against a hostile local process. */
export async function readSupportDiagnostics(profile:string,now=new Date()):Promise<SupportDiagnosticsResult>{
  if(!isAbsolute(profile)||!Number.isFinite(now.getTime()))return unavailable()
  for(let attempt=0;attempt<2;attempt++){
    try{
      const original=await lstat(profile,{bigint:true})
      if(!original.isDirectory()||original.isSymbolicLink()||original.ino===0n)return unavailable()
      const canonical=await realpath(profile)
      if(!identity(original,await lstat(canonical,{bigint:true})))return unavailable()
      const directory=join(canonical,'diagnostics')
      let root:BigIntStats
      try{root=await lstat(directory,{bigint:true})}catch(error){return missing(error)?empty():unavailable()}
      if(!root.isDirectory()||root.isSymbolicLink()||root.ino===0n||!samePath(directory,await realpath(directory)))return unavailable()
      const rootStable=async()=>{
        const current=await lstat(directory,{bigint:true})
        return current.isDirectory()&&!current.isSymbolicLink()&&identity(root,current)&&samePath(directory,await realpath(directory))&&identity(original,await lstat(profile,{bigint:true}))
      }
      const paths=NAMES.map(name=>join(directory,name))
      const states=await Promise.all(paths.map(inspect))
      const buffers:Buffer[]=[]
      let readable=0,unsafe=0,changed=false
      for(let i=0;i<paths.length;i++){
        const state=states[i]
        if(state.kind==='missing')continue
        if(state.kind==='unsafe'){unsafe++;continue}
        if(!await rootStable()){changed=true;break}
        const bytes=await readFixed(paths[i],state)
        if(bytes===null){changed=true;break}
        readable++
        buffers.push(bytes)
      }
      if(changed||!await rootStable()||!(await Promise.all(paths.map(inspect))).every((state,i)=>unchanged(states[i],state)))continue
      let discarded=false
      const lines=function*(){for(const bytes of buffers)yield* completeLines(bytes,()=>{discarded=true})}
      const result=scanReportEvents(lines(),now)
      const events=result.events
      return {status:unsafe?(readable?'partial':'unavailable'):discarded||result.discarded?'partial':events.length?'ready':'empty',events}
    }catch{/* path replacement or inaccessible data: retry once, never propagate raw error */}
  }
  return unavailable()
}
