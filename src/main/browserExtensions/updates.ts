import {lstat,mkdir,open,realpath,unlink} from 'node:fs/promises'
import {closeSync,fsyncSync,lstatSync,openSync,realpathSync,writeFileSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {createHash,type KeyObject} from 'node:crypto'
import {compareVersions,isBrowserDigest,isBrowserExtensionId,parseDescriptor,type BrowserDescriptor} from '@shared/browserExtensions/contract'
import {atomicWrite,readBounded} from '@shared/workspaceStore'
import {stageBrowserPackage,verifyBrowserPackage,removeVerifiedBrowserPackage} from './packages'
import {acceptBrowserIndex,authenticateBrowserIndex,browserIndexFresh,browserUpdateLimits,latestBrowserRelease,reviewedBrowserRelease,type BrowserUpdateIndex} from './updateTrust'

const fail=():never=>{throw Error('Browser extension update rejected')}
const missing=(e:unknown)=>(e as NodeJS.ErrnoException)?.code==='ENOENT'
const hash=(bytes:Buffer)=>createHash('sha256').update(bytes).digest('hex')
const samePath=(a:string,b:string)=>process.platform==='win32'?resolve(a).toLowerCase()===resolve(b).toLowerCase():resolve(a)===resolve(b)
type Source=Readonly<{baseUrl:string;key:KeyObject}>
type Options=Readonly<{source:Source|null;engineMajor:number;now?:()=>number;fetcher?:typeof fetch;allowLoopback?:boolean;onAuthorityChanged?:()=>void}>
export type UpdateCheck='unconfigured'|'fresh'|'unchanged'|'rate-limited'|'unavailable'|'blocked'
function canonicalBase(value:string,allowLoopback:boolean):string{
  if(typeof value!=='string'||value.length>512||!/^https?:\/\/[a-z0-9.-]+(?::[0-9]+)?\/(?:[a-zA-Z0-9_-]+\/)+$/.test(value))return fail()
  const url=new URL(value)
  if(url.href!==value||url.username||url.password||url.hostname.endsWith('.')||url.hash||url.search)return fail()
  if(url.protocol==='https:'&&!url.port&&/^(?:[a-z0-9-]+\.)+[a-z0-9-]+$/.test(url.hostname)&&!/^\d+\.\d+\.\d+\.\d+$/.test(url.hostname))return value
  if(allowLoopback&&url.protocol==='http:'&&url.hostname==='127.0.0.1'&&url.port)return value
  return fail()
}
async function request(url:string,limit:number,fetcher:typeof fetch):Promise<Buffer>{
  const response=await fetcher(url,{redirect:'error',credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store',signal:AbortSignal.timeout(10_000)})
  const length=response.headers.get('content-length')
  if(response.status!==200||!response.body||response.redirected||(response.url&&response.url!==url)||
     (length!==null&&(!/^\d+$/.test(length)||Number(length)>limit))){
    await response.body?.cancel().catch(()=>undefined);return fail()
  }
  const reader=response.body.getReader(),bytes=Buffer.alloc(limit)
  let offset=0
  try{
    for(;;){
      const part=await reader.read()
      if(part.done)return bytes.subarray(0,offset)
      if(offset+part.value.byteLength>limit)return fail()
      bytes.set(part.value,offset);offset+=part.value.byteLength
    }
  }finally{await reader.cancel().catch(()=>undefined);reader.releaseLock()}
}
async function directory(path:string):Promise<void>{
  if(path.length>170)return fail()
  await mkdir(path,{recursive:true})
  const stat=await lstat(path)
  if(!stat.isDirectory()||stat.isSymbolicLink()||!samePath(await realpath(path),path))return fail()
}
async function exists(path:string):Promise<boolean>{try{await lstat(path);return true}catch(e){if(missing(e))return false;throw e}}
async function cached(path:string):Promise<Buffer|null>{
  try{
    const before=await lstat(path)
    if(!before.isFile()||before.isSymbolicLink()||before.nlink!==1||!samePath(await realpath(path),path)||before.size>browserUpdateLimits.wireBytes)return fail()
    const bytes=await readBounded(path,browserUpdateLimits.wireBytes)
    const after=await lstat(path)
    if(!after.isFile()||after.isSymbolicLink()||after.nlink!==1||after.dev!==before.dev||after.ino!==before.ino||after.size!==bytes.length||before.mtimeMs!==after.mtimeMs)return fail()
    return bytes
  }catch(e){if(missing(e))return null;throw e}
}
/** Main-only, transport-independent update authority. Source null means no
 * network, no trust, and no directory creation. G1 owns scheduling and runtime
 * revocation/recreation. This service never opens game sessions. */
export class BrowserExtensionUpdates{
  private index:BrowserUpdateIndex|null=null
  private pendingIndex:BrowserUpdateIndex|null=null
  private diskDigest:string|null=null
  private unavailable=false
  private checking:Promise<UpdateCheck>|null=null
  private staging:Promise<BrowserDescriptor>|null=null
  private pruning=false
  private pruningDigest:string|null=null
  private pruneCursor=0
  private lastAttempt:number|null=null
  private lastSuccess:number|null=null
  private stopScheduler:(()=>void)|null=null
  private reschedule:(()=>void)|null=null
  private readonly now:()=>number
  private readonly fetcher:typeof fetch
  private readonly source:Source|null
  private constructor(private readonly root:string,private readonly options:Options){
    if(!Number.isSafeInteger(options.engineMajor)||options.engineMajor<1||options.engineMajor>999)throw Error('Invalid browser extension engine')
    this.now=options.now??(()=>Math.floor(Date.now()/1000))
    this.fetcher=options.fetcher??fetch
    this.source=options.source?Object.freeze({baseUrl:canonicalBase(options.source.baseUrl,options.allowLoopback===true),key:options.source.key}):null
    if(this.source&&(this.source.key.type!=='public'||this.source.key.asymmetricKeyType!=='ed25519'))throw Error('Invalid browser extension update key')
  }
  private get file(){return join(this.root,'reviewed-index.json')}
  private get marker(){return join(this.root,'index.pending')}
  private get fatalMarker(){return join(this.root,'authority.fatal')}
  private get packages(){return join(this.root,'packages')}
  private get allowLoopback(){return this.options.allowLoopback===true}
  static async open(root:string,options:Options):Promise<BrowserExtensionUpdates>{
    const updates=new BrowserExtensionUpdates(resolve(root),options)
    if(!updates.source)return updates
    try{
      await directory(updates.root)
      if(await exists(updates.marker)||await exists(updates.fatalMarker))return updates.block()
      const bytes=await cached(updates.file)
      if(bytes){
        // Verify signatures even for expired high-water marks; expired data
        // remains useful to reject rollback but never authorizes activation.
        updates.index=authenticateBrowserIndex(bytes,updates.source.key,updates.allowLoopback)
        updates.diskDigest=hash(bytes)
      }
    }catch{updates.block()}
    return updates
  }
  private block():this{this.unavailable=true;return this}
  /** Rare main-only emergency path: if a native document cannot be destroyed,
   * block the next process before requesting immediate exit. Never clear this
   * marker automatically. A disk failure still blocks this process. */
  blockForFatalTeardown():boolean{
    this.block()
    if(!this.source)return true
    let fd:number|undefined
    try{
      const stat=lstatSync(this.root)
      if(!stat.isDirectory()||stat.isSymbolicLink()||!samePath(realpathSync(this.root),this.root))return false
      fd=openSync(this.fatalMarker,'wx',0o600)
      writeFileSync(fd,'Browser extension native teardown failed; reviewed recovery required\\n')
      fsyncSync(fd);return true
    }catch(error){return (error as NodeJS.ErrnoException)?.code==='EEXIST'}
    finally{if(fd!==undefined)try{closeSync(fd)}catch{/* marker remains */}}
  }
  snapshot():Readonly<{configured:boolean;blocked:boolean;fresh:boolean;revision:number|null}>{
    return Object.freeze({configured:!!this.source,blocked:this.unavailable,fresh:!this.unavailable&&!!this.index&&browserIndexFresh(this.index,this.now()),revision:this.index?.revision??null})
  }
  isReviewed(raw:BrowserDescriptor):boolean{
    try{
      if(this.unavailable||!this.source)return false
      const descriptor=parseDescriptor(raw,this.allowLoopback),now=this.now()
      const reviewed=(index:BrowserUpdateIndex|null)=>!!reviewedBrowserRelease(index,descriptor,this.options.engineMajor,now)
      // Authenticated removals take effect immediately. Additions wait for disk.
      return reviewed(this.index)&&(!this.pendingIndex||reviewed(this.pendingIndex))
    }catch{return false}
  }
  latest(id:string):BrowserDescriptor|null{
    if(this.unavailable||this.pendingIndex||!this.source||!isBrowserExtensionId(id))return null
    return latestBrowserRelease(this.index,id,this.options.engineMajor,this.now())?.descriptor??null
  }
  /** Explicitly reviewed data compatibility is required; no automatic downgrade
   * because of network problems, revocation or a newer incompatible engine. */
  rollbackCandidate(failed:BrowserDescriptor):BrowserDescriptor|null{
    if(!this.isReviewed(failed)||this.latest(failed.id)?.digest!==failed.digest)return null
    const release=this.index?.releases.find(r=>r.descriptor.digest===failed.digest)
    const prior=this.index?.releases.find(r=>r.descriptor.digest===release?.rollbackDigest)?.descriptor
    return prior&&this.isReviewed(prior)?prior:null
  }
  check(manual=false):Promise<UpdateCheck>{
    if(!this.source)return Promise.resolve('unconfigured')
    if(this.unavailable)return Promise.resolve('blocked')
    if(this.checking)return this.checking
    if(this.pruning)return Promise.resolve('rate-limited')
    const now=this.now()
    // Startup may check anew; while running, regular checks at most once/day,
    // errors retry after 60s, manual checks share that minimum cooldown.
    if(this.lastAttempt!==null&&(now<this.lastAttempt||now-this.lastAttempt<60)||
       !manual&&this.lastSuccess!==null&&now-this.lastSuccess<86400)return Promise.resolve('rate-limited')
    this.lastAttempt=now
    const source=this.source
    this.checking=(async():Promise<UpdateCheck>=>{
      let bytes:Buffer,next:BrowserUpdateIndex,acceptance:'new'|'same'
      try{
        bytes=await request(source.baseUrl+'index.json',browserUpdateLimits.wireBytes,this.fetcher)
        next=authenticateBrowserIndex(bytes,source.key,this.allowLoopback)
        acceptance=acceptBrowserIndex(this.index,next,this.now())
      }catch{return 'unavailable'}
      // Transport errors preserve prior trust. During an authenticated transaction
      // existing contexts retain only the intersection of prior and next trust.
      // Main must retire invalidated documents synchronously, before disk awaits.
      try{
        if(acceptance==='new'){
          this.pendingIndex=next
          try{this.options.onAuthorityChanged?.()}catch{
            // Runtime teardown failure blocks all authority for this process, but
            // must not discard an authenticated revocation before persistence.
            this.block()
            try{this.options.onAuthorityChanged?.()}catch{/* blocked until restart */}
          }
        }
        await directory(this.root)
        const before=await cached(this.file)
        if((before?hash(before):null)!==this.diskDigest||await exists(this.marker))return fail()
        if(acceptance==='same'){this.lastSuccess=this.now();return 'unchanged'}
        const marker=await open(this.marker,'wx',0o600)
        try{await marker.writeFile('Browser extension index mutation pending\n');await marker.sync()}finally{await marker.close()}
        // No additions become trusted until the exact index is durably committed.
        await atomicWrite(this.file,bytes)
        this.diskDigest=hash(bytes)
        await unlink(this.marker)
        this.index=next;this.pendingIndex=null;this.lastSuccess=this.now()
        this.reschedule?.()
        return this.unavailable?'blocked':'fresh'
      }catch{
        this.block();this.pendingIndex=null
        // A failed durable transaction invalidates every context. A callback
        // failure must not restore trust or turn this into a successful check.
        try{this.options.onAuthorityChanged?.()}catch{/* remains blocked */}
        return 'blocked'
      }
    })().finally(()=>{this.checking=null})
    return this.checking
  }
  /** Explicit main-owned scheduler. Startup checks immediately; the service's
   * own 24h/60s limits remain authoritative. Wake at signed expiry even during
   * an in-flight fetch, without waiting for the next daily check. */
  startScheduler(onChecked?:(result:UpdateCheck)=>void):()=>void{
    if(!this.source||this.unavailable)return ()=>undefined
    if(!this.options.onAuthorityChanged)throw Error('Browser extension scheduler requires runtime invalidation')
    if(this.stopScheduler)return this.stopScheduler
    let timer:ReturnType<typeof setTimeout>|undefined,stopped=false,notifiedRevision:number|null=null
    const stop=()=>{
      if(stopped)return
      stopped=true;if(timer)clearTimeout(timer)
      this.stopScheduler=null;this.reschedule=null
    }
    const schedule=()=>{
      if(timer)clearTimeout(timer)
      if(stopped)return
      if(this.unavailable){stop();return}
      const now=this.now(),index=this.index
      const delay=index&&browserIndexFresh(index,now)?Math.min(60_000,(index.expiresAt-now)*1000):60_000
      timer=setTimeout(tick,delay);timer.unref?.()
    }
    const tick=()=>{
      if(stopped)return
      const index=this.index
      if(index&&!browserIndexFresh(index,this.now())){
        if(notifiedRevision!==index.revision){
          notifiedRevision=index.revision
          try{this.options.onAuthorityChanged?.()}catch{this.block()}
        }
      }else notifiedRevision=null
      schedule()
      if(!stopped)void this.check().then(result=>{
        schedule()
        if(!stopped)onChecked?.(result)
      },schedule)
    }
    this.stopScheduler=stop;this.reschedule=schedule
    tick()
    return stop
  }
  /** Stage, but never register/activate, the highest currently reviewed version.
   * Immutable digest directories are shared across accounts. */
  stageLatest(id:string,installed?:BrowserDescriptor):Promise<BrowserDescriptor>{
    if(this.staging||this.pruning)return Promise.reject(Error('Browser extension download or cleanup busy'))
    const latest=this.latest(id),source=this.source
    if(!latest||!source||installed&&(installed.id!==id||installed.gameId!==latest.gameId||installed.scope.origin!==latest.scope.origin||
      compareVersions(latest.version,installed.version)<=0))return Promise.reject(Error('No trusted newer browser extension'))
    this.staging=(async()=>{
      await directory(this.root)
      await directory(this.packages)
      const current=()=>!this.unavailable&&this.latest(id)?.digest===latest.digest&&this.isReviewed(latest)
      if(!current())return fail()
      const target=join(this.packages,latest.digest)
      if(await exists(target))await verifyBrowserPackage(this.packages,latest,this.allowLoopback)
      else{
        // URL is derived exclusively from the pinned static base + signed digest.
        if(!isBrowserDigest(latest.digest))return fail()
        const bytes=await request(source.baseUrl+'packages/'+latest.digest+'.json',latest.bytes,this.fetcher)
        if(!current())return fail()
        await stageBrowserPackage(this.packages,bytes,latest,this.allowLoopback)
      }
      if(!current())return fail()
      return latest
    })().finally(()=>{this.staging=null})
    return this.staging
  }
  /** Max two existing eligible trees attempted per successful feed check.
   * Do not enumerate unknown files; the authenticated index is the allowlist.
   * The coordinator supplies current/staged/last-good/live/pending protection. */
  async pruneUnused(protectedDigests:()=>ReadonlySet<string>|null):Promise<number>{
    const index=this.index
    if(!index||!this.source||this.unavailable||this.checking||this.staging||this.pruning||!browserIndexFresh(index,this.now()))return 0
    this.pruning=true
    let removed=0,attempts=0
    try{
      const latest=new Set(index.releases.flatMap(r=>{const d=this.latest(r.descriptor.id);return d?[d.digest]:[]}))
      for(let i=0;i<index.releases.length&&attempts<2;i++){
        const candidate=index.releases[(this.pruneCursor+i)%index.releases.length].descriptor
        const allowed=()=>{
          const keep=protectedDigests()
          return !this.unavailable&&this.index===index&&browserIndexFresh(index,this.now())&&keep!==null&&
            !keep.has(candidate.digest)&&!latest.has(candidate.digest)
        }
        if(!allowed()||!await exists(join(this.packages,candidate.digest)))continue
        attempts++;this.pruningDigest=candidate.digest
        try{if(await removeVerifiedBrowserPackage(this.packages,candidate,allowed,this.allowLoopback))removed++}
        catch{/* tampered, inaccessible or partially retired tree: preserve evidence */}
        finally{this.pruningDigest=null}
      }
      this.pruneCursor=(this.pruneCursor+Math.max(1,attempts))%Math.max(1,index.releases.length)
      return removed
    }finally{this.pruning=false}
  }
  stableForReopen():boolean{return this.snapshot().fresh&&!this.checking&&!this.pendingIndex}
  async verifyForActivation(raw:BrowserDescriptor):Promise<string>{
    const d=parseDescriptor(raw,this.allowLoopback)
    if(!this.isReviewed(d)||this.pruningDigest===d.digest)return fail()
    const path=await verifyBrowserPackage(this.packages,d,this.allowLoopback)
    if(!this.isReviewed(d)||this.pruningDigest===d.digest)return fail()
    return path
  }
}
