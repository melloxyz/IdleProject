import {randomUUID} from 'node:crypto'
import {buildSupportReport,serializeSupportReport} from '@shared/supportBundle'
import {validateSupportReviewRequest,validateSupportExportRequest,type PublicExtensionIdentity,type SupportPreview,type SupportExportResult,type SupportFormat,type SupportReviewRequest} from '@shared/supportReview'
import {publicIssueDestination,serializePublicReport,validatePublicReviewRequest,validatePublicHandoffRequest,type PublicPreview,type PublicHandoffResult} from '@shared/supportPublic'
import type {SupportMetadata} from '@shared/support'
import type {SupportDiagnosticsResult} from './supportDiagnostics'
type Ports={
  metadata:()=>SupportMetadata
  diagnostics:()=>Promise<SupportDiagnosticsResult>
  extensions:()=>PublicExtensionIdentity[]|null
  copy:(text:string)=>Promise<boolean>
  save:(text:string,format:SupportFormat,allowed:()=>boolean)=>Promise<'saved'|'cancelled'|'failed'>
  open:(url:string)=>Promise<boolean>
}
type Lifetime={started:number;expires:number}
type Snapshot=Lifetime & ({purpose:'local';preview:SupportPreview}|{purpose:'public';preview:PublicPreview})
type Retry=Lifetime & {id:string;destination:string}
const TTL=15*60*1000
const current=(life:Lifetime)=>Date.now()>=life.started&&Date.now()<life.expires
/** One in-memory reviewed snapshot, shared across local and public delivery modes. */
export class SupportReviewSession{
  private generation=0
  private pending=false
  private snapshot:Snapshot|null=null
  private retry:Retry|null=null
  constructor(private readonly ports:Ports){}
  invalidate():void{this.generation++;this.snapshot=null;this.retry=null}
  async prepare(input:unknown):Promise<SupportPreview|null>{
    const req=validateSupportReviewRequest(input)
    if(!req)return null
    const result=await this.prepareSnapshot(req,'local')
    return result?.purpose==='local'?{...result.preview}:null
  }
  async preparePublic(input:unknown):Promise<PublicPreview|null>{
    const req=validatePublicReviewRequest(input)
    if(!req)return null
    const result=await this.prepareSnapshot({...req,format:'text'},'public')
    return result?.purpose==='public'?{...result.preview}:null
  }
  private async prepareSnapshot(req:SupportReviewRequest,purpose:'local'|'public'):Promise<Snapshot|null>{
    if(this.pending)return null
    this.invalidate()
    const generation=this.generation
    this.pending=true
    try{
      const diagnostic=req.selection.events?await this.ports.diagnostics():null
      if(generation!==this.generation)return null
      const extensions=req.selection.extensions?this.ports.extensions():null
      const report=buildSupportReport({draft:req.draft,selection:req.selection,context:req.context,
        ...(req.selection.metadata?{metadata:this.ports.metadata()}:{}),
        ...(diagnostic?{events:diagnostic.events.map(event=>JSON.stringify(event))}:{}),
        ...(extensions?{extensions}:{})})
      const content=purpose==='public'?serializePublicReport(report):serializeSupportReport(report,req.format)
      if(!report||content===null||generation!==this.generation)return null
      const common={id:randomUUID(),content,redactions:report.redactions,
        ...(diagnostic?{diagnosticsStatus:diagnostic.status}:{}),
        ...(req.selection.extensions?{extensionsStatus:extensions===null?'unavailable' as const:'ready' as const}:{})}
      const started=Date.now(),expires=started+TTL
      if(purpose==='public'){
        const destination=publicIssueDestination(report.kind)
        if(!destination)return null
        this.snapshot={purpose,preview:{...common,format:'markdown',destination},started,expires}
      }else this.snapshot={purpose,preview:{...common,format:req.format},started,expires}
      return this.snapshot
    }catch{return null}finally{this.pending=false}
  }
  private lookup(id:string):Snapshot|null{
    const stored=this.snapshot
    if(stored&&!current(stored)){this.invalidate();return null}
    return stored?.preview.id===id?stored:null
  }
  async export(input:unknown):Promise<SupportExportResult>{
    const req=validateSupportExportRequest(input)
    if(!req)return 'invalid'
    if(this.pending)return 'busy'
    const stored=this.lookup(req.id)
    if(!stored||stored.purpose!=='local')return 'stale'
    this.snapshot=null
    this.pending=true
    const generation=this.generation
    const allowed=()=>generation===this.generation&&current(stored)
    try{
      if(!allowed())return 'cancelled'
      if(req.action==='copy')return await this.ports.copy(stored.preview.content)?'copied':'failed'
      return await this.ports.save(stored.preview.content,stored.preview.format,allowed)
    }catch{return 'failed'}finally{this.pending=false}
  }
  async handoff(input:unknown):Promise<PublicHandoffResult>{
    const req=validatePublicHandoffRequest(input)
    if(!req)return 'invalid'
    if(this.pending)return 'busy'
    const stored=this.lookup(req.id)
    if(!stored||stored.purpose!=='public')return 'stale'
    this.snapshot=null
    this.pending=true
    const generation=this.generation
    const receipt={id:stored.preview.id,destination:stored.preview.destination,started:stored.started,expires:stored.expires}
    const allowed=()=>generation===this.generation&&current(receipt)
    try{
      if(!allowed())return 'stale'
      try{if(!await this.ports.copy(stored.preview.content))return 'copy-failed'}catch{return 'copy-failed'}
      return await this.dispatchPublic(receipt,allowed)
    }finally{this.pending=false}
  }
  async retryPublic(input:unknown):Promise<PublicHandoffResult>{
    const req=validatePublicHandoffRequest(input)
    if(!req)return 'invalid'
    if(this.pending)return 'busy'
    const receipt=this.retry
    if(!receipt||receipt.id!==req.id)return 'stale'
    this.retry=null
    if(!current(receipt))return 'stale'
    const generation=this.generation
    this.pending=true
    try{return await this.dispatchPublic(receipt,()=>generation===this.generation&&current(receipt))}
    finally{this.pending=false}
  }
  private async dispatchPublic(receipt:Retry,allowed:()=>boolean):Promise<PublicHandoffResult>{
    if(!allowed())return 'copied-cancelled'
    try{if(await this.ports.open(receipt.destination))return 'opened'}catch{/* safe partial failure */}
    if(!allowed())return 'copied-cancelled'
    // No report bytes in the retry receipt. Retry never copies or recollects.
    this.retry=receipt
    return 'copied-open-failed'
  }
}
