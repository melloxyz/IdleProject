import { useEffect, useRef, useState } from 'react'
import { Button } from '@heroui/react'
import { Bug, LifeBuoy, Lightbulb, MessageSquare } from 'lucide-react'
import { t, type MessageKey } from '@shared/i18n'
import { emptySupportDraft, hasSupportDraft, reviewSupportDraft, SUPPORT_LIMITS, supportMetadata, type SupportContext, type SupportDraft, type SupportKind, type SupportMetadata } from '@shared/support'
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
type Page = 'home'|'help'|'form'|'review'
export function SupportModal({onClose,context}:{onClose:()=>void;context?:SupportContext}) {
  const locale=useAppStore(s=>s.snapshot.locale)
  const tr=(key:MessageKey)=>t(locale,key)
  const [page,setPage]=useState<Page>(context?'form':'home')
  const [draft,setDraft]=useState(()=>emptySupportDraft('bug'))
  const [metadata,setMetadata]=useState<SupportMetadata>({})
  const [include,setInclude]=useState({version:true,platform:true,code:true})
  const [attempted,setAttempted]=useState(false)
  const [discard,setDiscard]=useState(false)
  const [diagnosticFailed,setDiagnosticFailed]=useState(false)
  const heading=useRef<HTMLHeadingElement>(null)
  const mounted=useRef(false)
  useEffect(()=>{
    let active=true
    void window.idleproject.getSupportMetadata().then(value=>{if(active)setMetadata(supportMetadata(value))}).catch(()=>undefined)
    return()=>{active=false}
  },[])
  useEffect(()=>{
    if(mounted.current)heading.current?.focus()
    mounted.current=true
  },[page,discard])
  const reviewed=reviewSupportDraft(draft)
  const category=categories.find(item=>item.kind===draft.kind)!
  const fieldLabel=draft.kind==='bug'?'supportActual':draft.kind==='suggestion'?'supportDesired':'supportDescription'
  const change=(field:Exclude<keyof SupportDraft,'kind'>,value:string)=>setDraft(old=>({...old,[field]:value}))
  const close=()=>{if(hasSupportDraft(draft))setDiscard(true);else onClose()}
  const choose=(kind:SupportKind)=>{setDraft(emptySupportDraft(kind));setAttempted(false);setPage('form')}
  const back=()=>{if(page==='review')setPage('form');else if(hasSupportDraft(draft))setDiscard(true);else setPage('home')}
  const check=(key:keyof typeof include,label:MessageKey,value:string|undefined)=>(
    <label className="flex items-start gap-2 text-sm">
      <input type="checkbox" className="mt-1 shrink-0" checked={include[key]&&Boolean(value)} disabled={!value} onChange={e=>setInclude(old=>({...old,[key]:e.target.checked}))}/>
      <span className="min-w-0 break-words">{tr(label)}<span className="block text-xs text-muted">{value??tr('supportUnavailable')}</span></span>
    </label>
  )
  const platform=[metadata.platform==='win32'?'Windows':metadata.platform==='darwin'?'macOS':metadata.platform==='linux'?'Linux':undefined,metadata.arch].filter(Boolean).join(' ')||undefined
  const code=context?context.id+' · '+context.observedAt:undefined
  const field=(key:'summary'|'description'|'expected'|'steps',label:MessageKey,required=false)=>{
    const invalid=attempted&&required&&!draft[key].trim()
    const props={id:'support-'+key,value:draft[key],maxLength:SUPPORT_LIMITS[key],required,'aria-invalid':invalid,'aria-describedby':invalid?'support-validation':undefined,className:'w-full min-w-0 rounded-lg border border-hairline bg-field px-3 py-2 text-sm text-foreground focus-visible:outline focus-visible:outline-2'}
    return <div className="space-y-1"><label htmlFor={props.id} className="block text-sm font-medium">{tr(label)}</label>
      {key==='summary'?<input {...props} onChange={e=>change(key,e.target.value)}/>:<textarea {...props} rows={key==='description'?4:2} onChange={e=>change(key,e.target.value)}/>}
    </div>
  }
  const preview=(label:MessageKey,value:string|undefined)=>value?<div><dt className="text-xs text-muted">{tr(label)}</dt><dd className="whitespace-pre-wrap break-words text-sm">{value}</dd></div>:null
  const title=discard?'supportDiscardTitle':page==='home'?'supportQuestion':page==='help'?'supportHelp':page==='review'?'supportReview':category.label
  return <ShellModal title={tr('supportTitle')} onClose={close} className="sm:max-w-[600px]" footer={discard?<><Button variant="secondary" onPress={()=>setDiscard(false)}>{tr('supportKeep')}</Button><Button variant="danger" onPress={onClose}>{tr('supportDiscard')}</Button></>:page==='form'?<><Button variant="secondary" onPress={back}>{tr('supportBack')}</Button><Button onPress={()=>{setAttempted(true);if(reviewed)setPage('review')}}>{tr('supportReview')}</Button></>:page==='review'?<><Button variant="secondary" onPress={back}>{tr('supportEdit')}</Button><Button onPress={close}>{tr('supportClose')}</Button></>:<><Button variant="secondary" onPress={page==='help'?back:close}>{tr(page==='help'?'supportBack':'supportClose')}</Button></>}>
    <section data-support-page={discard?'discard':page} className="max-h-[60vh] min-w-0 space-y-4 overflow-y-auto p-1">
      <h3 ref={heading} tabIndex={-1} className="text-lg font-semibold outline-none">{tr(title)}</h3>
      {discard?<p className="text-sm text-muted">{tr('supportDiscardBody')}</p>:page==='home'?<>
        <button type="button" data-support-choice="help" onClick={()=>setPage('help')} className="flex w-full items-start gap-3 rounded-xl border border-hairline p-3 text-left hover:bg-canvas-soft focus-visible:outline focus-visible:outline-2"><LifeBuoy className="mt-1 size-5 shrink-0 text-muted" aria-hidden="true"/><span><span className="block font-medium">{tr('supportHelp')}</span><span className="block text-sm text-muted">{tr('supportHelpDesc')}</span></span></button>
        {categories.map(item=><button key={item.kind} type="button" data-support-choice={item.kind} onClick={()=>choose(item.kind)} className="flex w-full items-start gap-3 rounded-xl border border-hairline p-3 text-left hover:bg-canvas-soft focus-visible:outline focus-visible:outline-2"><item.icon className="mt-1 size-5 shrink-0 text-muted" aria-hidden="true"/><span><span className="block font-medium">{tr(item.label)}</span><span className="block text-sm text-muted">{tr(item.description)}</span></span></button>)}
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
        <fieldset className="space-y-2 rounded-lg border border-hairline p-3"><legend className="px-1 text-sm font-medium">{tr('supportExtra')}</legend>{check('version','supportVersion',metadata.version)}{check('platform','supportPlatform',platform)}{check('code','supportCode',code)}</fieldset>
      </>:reviewed?<><p className="rounded-lg bg-canvas-soft p-3 text-sm text-muted">{tr('supportLocalOnly')}</p><dl className="space-y-3" data-support-review>{preview('supportSummary',reviewed.summary)}{preview(fieldLabel,reviewed.description)}{preview('supportExpected',reviewed.expected)}{preview('supportSteps',reviewed.steps)}{include.version&&preview('supportVersion',metadata.version)}{include.platform&&preview('supportPlatform',platform)}{include.code&&preview('supportCode',code)}</dl></>:null}
    </section>
  </ShellModal>
}
