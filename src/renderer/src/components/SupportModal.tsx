import { useEffect, useRef, useState } from 'react'
import { Button } from '@heroui/react'
import { Bug, LifeBuoy, Lightbulb, MessageSquare, ShieldCheck } from 'lucide-react'
import { t, type MessageKey } from '@shared/i18n'
import { emptySupportDraft, hasSupportDraft, reviewSupportDraft, SUPPORT_LIMITS, type SupportContext, type SupportDraft, type SupportKind } from '@shared/support'
import type { SupportPreview,SupportFormat,SupportSelection,SupportExportResult } from '@shared/supportReview'
import { PUBLIC_ISSUE_CHOOSER, type PublicPreview,type PublicHandoffResult } from '@shared/supportPublic'
import { SECURITY_POLICY_URL,type SecurityPolicyResult } from '@shared/securityPolicy'
import { useAppStore } from '../store'
import { ShellModal } from './ShellModal'

const categories = [
  {kind:'bug',label:'supportBug',description:'supportBugDesc',icon:Bug},
  {kind:'suggestion',label:'supportSuggestion',description:'supportSuggestionDesc',icon:Lightbulb},
  {kind:'other',label:'supportOther',description:'supportOtherDesc',icon:MessageSquare}
] as const
const recovery:Record<SupportContext['recovery'],MessageKey> = {
  none:'supportRecoveryGeneric','retry-game':'supportRecoveryGame','restart-app':'supportRecoveryRestart',
  'check-storage':'supportRecoveryStorage','check-diagnostics':'supportRecoveryGeneric','retry-update':'supportRecoveryUpdate',
  'refresh-catalog':'supportRecoveryCatalog','check-clock':'supportRecoveryClock','review-extension':'supportRecoveryExtension'
}
type Page = 'home'|'help'|'form'|'review'|'security'
export function SupportModal({onClose,context}:{onClose:()=>void;context?:SupportContext}) {
  const locale=useAppStore(s=>s.snapshot.locale)
  const tr=(key:MessageKey)=>t(locale,key)
  const [page,setPage]=useState<Page>(context?'form':'home')
  const [draft,setDraft]=useState(()=>emptySupportDraft('bug'))
  const [include,setInclude]=useState<SupportSelection>({metadata:false,events:false,extensions:false,context:false})
  const [format,setFormat]=useState<SupportFormat>('text')
  const [destination,setDestination]=useState<'local'|'public'>('local')
  const [report,setReport]=useState<SupportPreview|PublicPreview|null>(null)
  const [publicResult,setPublicResult]=useState<PublicHandoffResult|null>(null)
  const [confirmed,setConfirmed]=useState(false)
  const [busy,setBusy]=useState(false)
  const busyRef=useRef(false)
  const generation=useRef(0)
  const [prepareFailed,setPrepareFailed]=useState(false)
  const [result,setResult]=useState<SupportExportResult|null>(null)
  const [attempted,setAttempted]=useState(false)
  const [discard,setDiscard]=useState(false)
  const [diagnosticFailed,setDiagnosticFailed]=useState(false)
  const [securityResult,setSecurityResult]=useState<SecurityPolicyResult|null>(null)
  const heading=useRef<HTMLHeadingElement>(null)
  const mounted=useRef(false)
  useEffect(()=>()=>{generation.current++;void window.idleproject.invalidateSupportReport().catch(()=>undefined)},[])
  useEffect(()=>{
    if(mounted.current)heading.current?.focus()
    mounted.current=true
  },[page,discard])
  const reviewed=reviewSupportDraft(draft)
  const category=categories.find(item=>item.kind===draft.kind)!
  const fieldLabel=draft.kind==='bug'?'supportActual':draft.kind==='suggestion'?'supportDesired':'supportDescription'
  const invalidate=()=>{
    generation.current++
    setReport(null);setConfirmed(false);setResult(null);setPublicResult(null);setPrepareFailed(false)
    void window.idleproject.invalidateSupportReport().catch(()=>undefined)
  }
  const change=(field:Exclude<keyof SupportDraft,'kind'>,value:string)=>{setPrepareFailed(false);setDraft(old=>({...old,[field]:value}))}
  const close=()=>{if(busyRef.current)return;if(hasSupportDraft(draft))setDiscard(true);else{invalidate();onClose()}}
  const discardDraft=()=>{invalidate();onClose()}
  const choose=(kind:SupportKind)=>{invalidate();setDestination('local');setDraft(emptySupportDraft(kind));setAttempted(false);setInclude({metadata:false,events:false,extensions:false,context:false});setPage('form')}
  const back=()=>{if(busyRef.current)return;if(page==='review'){invalidate();setPage('form')}else if(hasSupportDraft(draft))setDiscard(true);else setPage('home')}
  const changeDestination=(value:'local'|'public')=>{if(busyRef.current)return;invalidate();setDestination(value);setPage('form')}
  const prepare=async()=>{
    setAttempted(true)
    if(!reviewed||busyRef.current)return
    busyRef.current=true;setBusy(true)
    const current=++generation.current
    setPrepareFailed(false);setConfirmed(false);setResult(null);setPublicResult(null);setReport(null)
    try{
      const request={draft,selection:include,...(include.context&&context?{context:{id:context.id,observedAt:context.observedAt}}:{})}
      const value=destination==='public'?await window.idleproject.preparePublicSupportReport({...request,purpose:'public'}):await window.idleproject.prepareSupportReport({...request,format})
      if(current!==generation.current)return
      if(value){setReport(value);setPage('review')}else setPrepareFailed(true)
    }catch{if(current===generation.current)setPrepareFailed(true)}
    finally{busyRef.current=false;if(current===generation.current)setBusy(false)}
  }
  const exportReport=async(action:'copy'|'save')=>{
    if(!report||report.format==='markdown'||!confirmed||result||busyRef.current)return
    const current=generation.current
    busyRef.current=true;setBusy(true)
    try{
      const value=await window.idleproject.exportSupportReport({id:report.id,action})
      if(current===generation.current)setResult(value)
    }catch{if(current===generation.current)setResult('failed')}
    finally{busyRef.current=false;if(current===generation.current){setBusy(false);setConfirmed(false)}}
  }
  const handoff=async(retry=false)=>{
    if(!report||report.format!=='markdown'||!confirmed||busyRef.current||(retry?publicResult!=='copied-open-failed':publicResult!==null))return
    const current=generation.current
    busyRef.current=true;setBusy(true)
    try{
      const request={id:report.id,acknowledged:true as const}
      const value=await (retry?window.idleproject.retryPublicSupportReport(request):window.idleproject.handoffPublicSupportReport(request))
      if(current===generation.current)setPublicResult(value)
    }catch{if(current===generation.current)setPublicResult('invalid')}
    finally{busyRef.current=false;if(current===generation.current){setBusy(false);setConfirmed(false)}}
  }
  const openSecurity=async()=>{
    if(page!=='security'||busyRef.current)return
    const current=generation.current
    busyRef.current=true;setBusy(true);setSecurityResult(null)
    try{
      const value=await window.idleproject.openSecurityPolicy()
      if(current===generation.current)setSecurityResult(value)
    }catch{if(current===generation.current)setSecurityResult('failed')}
    finally{busyRef.current=false;if(current===generation.current)setBusy(false)}
  }
  const check=(key:keyof SupportSelection,label:MessageKey,available=true)=>(
    <label className="flex items-start gap-2 text-sm">
      <input type="checkbox" data-support-opt={key} className="mt-1 shrink-0" checked={include[key]===true} disabled={busy||!available} onChange={e=>setInclude(old=>({...old,[key]:e.target.checked}))}/>
      <span className="min-w-0 break-words">{tr(label)}{key==='context'&&context?<span className="block text-xs text-muted">{context.id} · {context.observedAt}</span>:null}</span>
    </label>
  )
  const field=(key:'summary'|'description'|'expected'|'steps',label:MessageKey,required=false)=>{
    const invalid=attempted&&required&&!draft[key].trim()
    const props={id:'support-'+key,value:draft[key],maxLength:SUPPORT_LIMITS[key],disabled:busy,required,'aria-invalid':invalid,'aria-describedby':invalid?'support-validation':undefined,className:'w-full min-w-0 rounded-lg border border-hairline bg-field px-3 py-2 text-sm text-foreground focus-visible:outline focus-visible:outline-2'}
    return <div className="space-y-1"><label htmlFor={props.id} className="block text-sm font-medium">{tr(label)}</label>
      {key==='summary'?<input {...props} onChange={e=>change(key,e.target.value)}/>:<textarea {...props} rows={key==='description'?4:2} onChange={e=>change(key,e.target.value)}/>}
    </div>
  }
  const title=discard?'supportDiscardTitle':page==='home'?'supportQuestion':page==='help'?'supportHelp':page==='security'?'supportSecurity':page==='review'?'supportReview':category.label
  const statusKey:MessageKey|undefined=result==='copied'?'supportBundleCopied':result==='saved'?'supportBundleSaved':result==='cancelled'?'supportBundleCancelled':result?'supportBundleExportFailed':undefined
  const publicStatus:MessageKey|undefined=publicResult==='opened'?'supportPublicOpened':publicResult==='copy-failed'?'supportPublicCopyFailed':publicResult==='copied-open-failed'?'supportPublicOpenFailed':publicResult==='copied-cancelled'?'supportPublicCancelled':publicResult?'supportPublicStale':undefined
  return <ShellModal title={tr('supportTitle')} onClose={close} keyboardDismissDisabled={busy} className="sm:max-w-[640px]" footer={discard?<><Button variant="secondary" onPress={()=>setDiscard(false)}>{tr('supportKeep')}</Button><Button variant="danger" onPress={discardDraft}>{tr('supportDiscard')}</Button></>:page==='form'?<><Button variant="secondary" isDisabled={busy} onPress={back}>{tr('supportBack')}</Button><Button isDisabled={busy} onPress={()=>{void prepare()}}>{tr(busy?'supportBundlePreparing':'supportReview')}</Button></>:page==='review'?<><Button variant="secondary" isDisabled={busy} onPress={back}>{tr('supportEdit')}</Button><Button variant="secondary" isDisabled={busy} onPress={close}>{tr('supportClose')}</Button></>:<><Button variant="secondary" isDisabled={busy} onPress={page==='help'||page==='security'?back:close}>{tr(page==='help'||page==='security'?'supportBack':'supportClose')}</Button></>}>
    <section data-support-page={discard?'discard':page} className="max-h-[60vh] min-w-0 space-y-4 overflow-y-auto p-1">
      <h3 ref={heading} tabIndex={-1} className="text-lg font-semibold outline-none">{tr(title)}</h3>
      {discard?<p className="text-sm text-muted">{tr('supportDiscardBody')}</p>:page==='home'?<>
        <button type="button" data-support-choice="help" onClick={()=>setPage('help')} className="flex w-full items-start gap-3 rounded-xl border border-hairline p-3 text-left hover:bg-canvas-soft focus-visible:outline focus-visible:outline-2"><LifeBuoy className="mt-1 size-5 shrink-0 text-muted" aria-hidden="true"/><span><span className="block font-medium">{tr('supportHelp')}</span><span className="block text-sm text-muted">{tr('supportHelpDesc')}</span></span></button>
        {categories.map(item=><button key={item.kind} type="button" data-support-choice={item.kind} onClick={()=>choose(item.kind)} className="flex w-full items-start gap-3 rounded-xl border border-hairline p-3 text-left hover:bg-canvas-soft focus-visible:outline focus-visible:outline-2"><item.icon className="mt-1 size-5 shrink-0 text-muted" aria-hidden="true"/><span><span className="block font-medium">{tr(item.label)}</span><span className="block text-sm text-muted">{tr(item.description)}</span></span></button>)}
        <button type="button" data-support-choice="security" onClick={()=>{setSecurityResult(null);setPage('security')}} className="flex w-full items-start gap-3 rounded-xl border border-hairline p-3 text-left hover:bg-canvas-soft focus-visible:outline focus-visible:outline-2"><ShieldCheck className="mt-1 size-5 shrink-0 text-muted" aria-hidden="true"/><span><span className="block font-medium">{tr('supportSecurity')}</span><span className="block text-sm text-muted">{tr('supportSecurityDesc')}</span></span></button>
      </>:page==='security'?<>
        <p className="text-sm text-muted">{tr('supportSecurityInstructions')}</p>
        <p data-support-security-url className="select-text break-all rounded-lg border border-hairline p-3 font-mono text-xs">{SECURITY_POLICY_URL}</p>
        <Button isDisabled={busy} onPress={()=>{void openSecurity()}}>{tr(busy?'supportSecurityBusy':'supportSecurityOpen')}</Button>
        {securityResult?<p data-support-security-result={securityResult} role="status" className="text-sm">{tr(securityResult==='opened'?'supportSecurityOpened':'supportSecurityFailed')}</p>:null}
      </>:page==='help'?<>
        <p className="text-sm">{tr(context?recovery[context.recovery]:'supportRecoveryGeneric')}</p>
        <Button variant="secondary" onPress={()=>{void window.idleproject.openDiagnostics().then(ok=>setDiagnosticFailed(!ok)).catch(()=>setDiagnosticFailed(true))}}>{tr('runtimeDiagnostics')}</Button>
        {diagnosticFailed?<p role="alert" className="text-sm text-signal">{tr('supportDiagnosticsFailed')}</p>:null}
      </>:page==='form'?<>
        {context?<div className="rounded-lg border border-hairline bg-canvas-soft p-3 text-sm"><p className="font-mono">{context.id}</p><p>{tr(recovery[context.recovery])}</p></div>:null}
        <p className="text-xs text-muted">{tr('supportPrivacy')}</p>
        {field('summary','supportSummary',true)}
        {field('description',fieldLabel,true)}
        {draft.kind==='bug'?<>{field('expected','supportExpected')}{field('steps','supportSteps')}</>:null}
        {attempted&&!reviewed?<p id="support-validation" role="alert" className="text-sm text-signal">{tr('supportRequired')}</p>:null}
        <fieldset className="space-y-2 rounded-lg border border-hairline p-3"><legend className="px-1 text-sm font-medium">{tr('supportExtra')}</legend>
          {check('metadata','supportBundleMetadata')}{check('events','supportBundleEvents')}{check('extensions','supportBundleExtensions')}{context?check('context','supportCode'):null}
        </fieldset>
        <fieldset className="space-y-2 rounded-lg border border-hairline p-3"><legend className="px-1 text-sm font-medium">{tr('supportDestination')}</legend>
          <label className="flex items-start gap-2 text-sm"><input type="radio" name="support-destination" data-support-destination="local" checked={destination==='local'} disabled={busy} onChange={()=>changeDestination('local')}/>{tr('supportDestinationLocal')}</label>
          <label className="flex items-start gap-2 text-sm"><input type="radio" name="support-destination" data-support-destination="public" checked={destination==='public'} disabled={busy} onChange={()=>changeDestination('public')}/>{tr('supportDestinationPublic')}</label>
        </fieldset>
        {destination==='public'?<p className="rounded-lg bg-canvas-soft p-3 text-sm text-muted">{tr('supportPublicWarning')}</p>:<div className="space-y-1"><label htmlFor="support-format" className="text-sm font-medium">{tr('supportBundleFormat')}</label>
          <select id="support-format" disabled={busy} className="w-full rounded-lg border border-hairline bg-field px-3 py-2 text-sm text-foreground" value={format} onChange={e=>setFormat(e.target.value==='json'?'json':'text')}><option value="text">{tr('supportBundleText')}</option><option value="json">{tr('supportBundleJson')}</option></select>
        </div>}
        {prepareFailed?<p role="alert" className="text-sm text-signal">{tr('supportBundleFailed')}</p>:null}
      </>:<>
        <p className="rounded-lg bg-canvas-soft p-3 text-sm text-muted">{tr(destination==='public'?'supportPublicWarning':'supportLocalOnly')}</p>
        {report?<><p className="text-xs text-muted">{tr('supportBundleRedaction')} {tr('supportBundleRedactions')} {report.redactions}</p>
          {report.diagnosticsStatus&&report.diagnosticsStatus!=='ready'?<p role="status" className="text-xs text-muted">{tr(report.diagnosticsStatus==='partial'?'supportBundlePartial':report.diagnosticsStatus==='empty'?'supportBundleEmpty':'supportBundleUnavailable')}</p>:null}
          {report.extensionsStatus==='unavailable'?<p role="status" className="text-xs text-muted">{tr('supportBundleExtensionsUnavailable')}</p>:null}
          <p className="text-xs text-muted">{tr('supportBundleSchema')}</p>
          <pre tabIndex={0} data-support-review className="max-h-[36vh] overflow-auto whitespace-pre-wrap break-words rounded-lg border border-hairline bg-field p-3 font-mono text-xs text-foreground">{report.content}</pre>
          {report.format==='markdown'?<>
            <p className="text-sm text-muted">{tr('supportPublicInstructions')}</p>
            <div className="space-y-1 rounded-lg border border-hairline p-3">
              <p className="text-sm font-medium">{tr('supportPublicDestination')}</p>
              <p data-support-public-url className="select-text break-all font-mono text-xs">{report.destination}</p>
              <p className="text-xs text-muted">{tr('supportPublicManual')}</p>
              <p className="select-text break-all font-mono text-xs">{PUBLIC_ISSUE_CHOOSER}</p>
            </div>
            <label className="flex items-start gap-2 text-sm"><input type="checkbox" data-support-public-confirm className="mt-1 shrink-0" checked={confirmed} disabled={busy||publicResult!==null&&publicResult!=='copied-open-failed'} onChange={e=>setConfirmed(e.target.checked)}/>{tr('supportPublicConfirm')}</label>
            <div className="flex flex-wrap gap-2">
              {publicResult===null?<Button isDisabled={!confirmed||busy} onPress={()=>{void handoff()}}>{tr('supportPublicHandoff')}</Button>:publicResult==='copied-open-failed'?<Button isDisabled={!confirmed||busy} onPress={()=>{void handoff(true)}}>{tr('supportPublicRetry')}</Button>:null}
              {publicResult!==null?<Button variant="secondary" isDisabled={busy} onPress={()=>{void prepare()}}>{tr('supportBundleAgain')}</Button>:null}
              <Button variant="secondary" isDisabled={busy} onPress={()=>changeDestination('local')}>{tr('supportPublicLocalFallback')}</Button>
            </div>
            {publicStatus?<p data-support-public-result={publicResult} role="status" className="text-sm">{tr(publicStatus)}</p>:null}
          </>:<>
            <label className="flex items-start gap-2 text-sm"><input type="checkbox" data-support-confirm className="mt-1 shrink-0" checked={confirmed} disabled={busy||result!==null} onChange={e=>setConfirmed(e.target.checked)}/>{tr('supportBundleConfirm')}</label>
            <p className="text-xs text-muted">{tr('supportBundleNoOverwrite')}</p>
            <div className="flex flex-wrap gap-2">{result?<Button onPress={()=>{void prepare()}} isDisabled={busy}>{tr('supportBundleAgain')}</Button>:<><Button variant="secondary" isDisabled={!confirmed||busy} onPress={()=>{void exportReport('copy')}}>{tr('supportBundleCopy')}</Button><Button isDisabled={!confirmed||busy} onPress={()=>{void exportReport('save')}}>{tr('supportBundleSave')}</Button></>}</div>
            {statusKey?<p data-support-export-result={result} role="status" className="text-sm">{tr(statusKey)}</p>:null}
          </>}
        </>:<>{prepareFailed?<p role="alert" className="text-sm text-signal">{tr('supportBundleFailed')}</p>:null}<Button isDisabled={busy} onPress={()=>{void prepare()}}>{tr(busy?'supportBundlePreparing':'supportBundleAgain')}</Button></>}
      </>}

    </section>
  </ShellModal>
}
