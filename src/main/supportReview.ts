import {randomUUID} from 'node:crypto'
import {buildSupportReport,serializeSupportReport} from '@shared/supportBundle'
import {validateSupportReviewRequest,validateSupportExportRequest,type PublicExtensionIdentity,type SupportPreview,type SupportExportResult,type SupportFormat} from '@shared/supportReview'
import type {SupportMetadata} from '@shared/support'
import type {SupportDiagnosticsResult} from './supportDiagnostics'
type Ports={
  metadata:()=>SupportMetadata
  diagnostics:()=>Promise<SupportDiagnosticsResult>
  extensions:()=>PublicExtensionIdentity[]|null
  copy:(text:string)=>Promise<boolean>
  save:(text:string,format:SupportFormat,allowed:()=>boolean)=>Promise<'saved'|'cancelled'|'failed'>
}
const TTL=15*60*1000
/** One in-memory reviewed snapshot. Main owns exact serialized bytes, not a renderer-supplied payload. */
export class SupportReviewSession{
  private generation=0
  private pending=false
  private snapshot:{preview:SupportPreview;expires:number;started:number}|null=null
  constructor(private readonly ports:Ports){}
  invalidate():void{this.generation++;this.snapshot=null}
  async prepare(input:unknown):Promise<SupportPreview|null>{
    const req=validateSupportReviewRequest(input)
    if(!req||this.pending)return null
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
      const content=serializeSupportReport(report,req.format)
      if(!report||content===null||generation!==this.generation)return null
      const preview:SupportPreview={id:randomUUID(),format:req.format,content,redactions:report.redactions,
        ...(diagnostic?{diagnosticsStatus:diagnostic.status}:{}),
        ...(req.selection.extensions?{extensionsStatus:extensions===null?'unavailable':'ready'}:{})}
      const started=Date.now()
      this.snapshot={preview,started,expires:started+TTL}
      return {...preview}
    }catch{return null}finally{this.pending=false}
  }
  async export(input:unknown):Promise<SupportExportResult>{
    const req=validateSupportExportRequest(input)
    if(!req)return 'invalid'
    if(this.pending)return 'busy'
    const stored=this.snapshot,now=Date.now()
    if(!stored||stored.preview.id!==req.id||now<stored.started||now>=stored.expires){if(stored&&(now<stored.started||now>=stored.expires))this.invalidate();return 'stale'}
    this.snapshot=null
    this.pending=true
    const generation=this.generation
    const allowed=()=>generation===this.generation&&Date.now()>=stored.started&&Date.now()<stored.expires
    try{
      if(!allowed())return 'cancelled'
      if(req.action==='copy')return await this.ports.copy(stored.preview.content)?'copied':'failed'
      return await this.ports.save(stored.preview.content,stored.preview.format,allowed)
    }catch{return 'failed'}finally{this.pending=false}
  }
}
