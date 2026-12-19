import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { Button } from '@heroui/react'
import { HardDrive } from 'lucide-react'
import { MAX_CACHE_ACCOUNTS, cacheDelta, type CacheReview, type CacheRow, type CacheOutcome } from '@shared/cacheMaintenance'
import { cacheText } from '@shared/cacheText'
import type { WorkspaceSnapshot } from '@shared/types'

export const CachePanel = memo(function CachePanel({snapshot}:{snapshot:WorkspaceSnapshot}) {
  const tr = (key:Parameters<typeof cacheText>[1]) => cacheText(snapshot.locale,key)
  const accounts = useMemo(() => snapshot.tabs.flatMap(tab => tab.accountOrder.flatMap(id => {
    const a = snapshot.accounts[id]
    return a ? [{id,name:a.name,game:tab.name,status:a.status}] : []
  })), [snapshot.accounts,snapshot.tabs])
  const [page,setPage] = useState(0)
  const [rows,setRows] = useState<CacheRow[]>([])
  const [selected,setSelected] = useState<string[]>([])
  const [review,setReview] = useState<CacheReview|null>(null)
  const [results,setResults] = useState<CacheOutcome[]>([])
  const [resultRows,setResultRows] = useState<CacheRow[]>([])
  const [busy,setBusy] = useState(false)
  const [message,setMessage] = useState<'stale'|'error'|'canceled'|null>(null)
  const [progress,setProgress] = useState<{completed:number;total:number}|null>(null)
  const [canceling,setCanceling] = useState(false)
  const working = useRef(false)
  const hasReview = useRef(false)
  const mounted = useRef(true)
  const pageCount = Math.max(1,Math.ceil(accounts.length/MAX_CACHE_ACCOUNTS))
  const index = Math.min(page,pageCount-1)
  const visible = accounts.slice(index*MAX_CACHE_ACCOUNTS,(index+1)*MAX_CACHE_ACCOUNTS)
  const formatter = useMemo(()=>new Intl.NumberFormat(snapshot.locale==='pt'?'pt-BR':snapshot.locale,{maximumFractionDigits:2}),[snapshot.locale])
  const bytes = (value:number|null) => value===null ? tr('unavailable') : formatter.format(value/1024**2)+' MiB'

  useEffect(()=>{
    mounted.current=true
    const off=window.idleproject.onCacheProgress(value=>{if(working.current)setProgress(value)})
    return ()=>{
      mounted.current=false
      off()
      if(working.current||hasReview.current) void window.idleproject.cacheCancel().catch(()=>undefined)
    }
  },[])
  const cancelReview = async () => {
    hasReview.current=false
    setReview(null)
    try { await window.idleproject.cacheCancel() } catch { /* host invalidates on teardown */ }
  }
  const perform = async (action:()=>Promise<void>) => {
    if(working.current)return
    working.current=true
    setBusy(true);setMessage(null);setCanceling(false)
    try { await action() }
    catch { if(mounted.current)setMessage('error') }
    finally { working.current=false;if(mounted.current){setBusy(false);setProgress(null);setCanceling(false)} }
  }
  const scan = () => void perform(async()=>{
    await cancelReview()
    if(!mounted.current)return
    setSelected([]);setRows([]);setResults([])
    const next=await window.idleproject.cacheInspect(visible.map(a=>a.id))
    if(!mounted.current)return
    if(next)setRows(next);else setMessage('error')
  })
  const prepare = () => void perform(async()=>{
    const next=await window.idleproject.cachePrepare(selected)
    if(!mounted.current){if(next)void window.idleproject.cacheCancel().catch(()=>undefined);return}
    if(next){hasReview.current=true;setReview(next)}else setMessage('stale')
  })
  const execute = () => {
    if(!review)return
    const approved=review
    void perform(async()=>{
      setProgress({completed:0,total:approved.rows.length})
      hasReview.current=false;setReview(null);setResults([]);setResultRows(approved.rows)
      const outcome=await window.idleproject.cacheExecute(approved.token)
      if(!mounted.current)return
      setSelected([]);setRows([])
      if(outcome.status==='finished')setResults(outcome.results)
      else setMessage(outcome.status==='busy'?'error':outcome.status)
    })
  }
  const changePage=(next:number)=>{setPage(next);setSelected([]);setRows([]);setMessage(null);if(hasReview.current)void cancelReview()}
  const toggle=(id:string)=>{if(hasReview.current)void cancelReview();setSelected(old=>old.includes(id)?old.filter(x=>x!==id):[...old,id]);setMessage(null)}
  const cancel=()=>{
    if(working.current){setCanceling(true);void window.idleproject.cacheCancel().catch(()=>{if(mounted.current)setMessage('error')})}
    else void cancelReview()
  }
  return <section className="min-w-0 rounded-xl border border-hairline bg-canvas p-3" data-testid="cache-maintenance">
    <h2 className="flex items-center gap-2 text-base font-semibold"><HardDrive className="size-4" aria-hidden="true"/>{tr('title')}</h2>
    <p className="mt-1 text-xs text-muted">{tr('note')}</p>
    <p className="mt-1 text-xs text-muted">{tr('scanNote')}</p>
    <div className="my-3 flex flex-wrap gap-2">
      <Button size="sm" variant="secondary" isDisabled={busy||visible.length===0||!!review} onPress={scan}>{tr('scan')}</Button>
      <Button size="sm" variant="primary" isDisabled={busy||selected.length===0||!!review} onPress={prepare}>{tr('review')} ({selected.length})</Button>
    </div>
    {visible.length===0?<p className="text-sm text-muted">{tr('empty')}</p>:<div className="overflow-x-auto"><table className="w-full min-w-[420px] text-left text-sm tabular-nums">
      <thead className="text-xs text-muted"><tr><th scope="col" className="p-2">{tr('select')}</th><th scope="col" className="p-2">{tr('account')}</th><th scope="col" className="p-2">{tr('state')}</th><th scope="col" className="p-2">{tr('size')}</th></tr></thead>
      <tbody>{visible.map(a=>{
        const row=rows.find(r=>r.id===a.id)
        const select=a.status==='closed'&&row?.status==='measured'&&(row.bytes??0)>0
        return <tr key={a.id} className="border-t border-hairline"><td className="p-2"><input type="checkbox" aria-label={tr('select')+' '+a.name+' / '+a.game} checked={selected.includes(a.id)&&select} disabled={busy||!select} onChange={()=>toggle(a.id)}/></td><th scope="row" className="break-all p-2 font-normal">{a.name}<span className="block text-xs text-muted">{a.game}</span></th><td className="p-2 text-xs">{tr(a.status==='running'?'active':row?.status??'noMeasure')}</td><td className="p-2">{a.status==='running'||!row?'-':bytes(row.bytes)}</td></tr>
      })}</tbody></table></div>}
    <div className="mt-2 flex items-center justify-end gap-2"><Button size="sm" variant="secondary" isDisabled={busy||index===0||!!review} onPress={()=>changePage(index-1)}>{tr('previous')}</Button><span className="text-xs text-muted">{index+1}/{pageCount}</span><Button size="sm" variant="secondary" isDisabled={busy||index+1>=pageCount||!!review} onPress={()=>changePage(index+1)}>{tr('next')}</Button></div>
    {review?<section className="mt-3 rounded-md border border-hairline p-3" aria-label={tr('review')}>
      <p className="text-sm">{tr('reviewed')}</p>
      <ul className="my-2 space-y-1 text-sm">{review.rows.map(row=><li key={row.id} className="break-all">{row.name} / {row.game}: {bytes(row.bytes)}</li>)}</ul>
      <div className="flex flex-wrap gap-2"><Button size="sm" variant="secondary" onPress={cancel}>{tr('cancel')}</Button><Button size="sm" variant="primary" onPress={execute}>{tr('confirm')}</Button></div>
    </section>:null}
    {busy?<div role="status" className="mt-3 flex flex-wrap items-center gap-2 text-sm">{tr('cleaning')}{progress?' '+progress.completed+'/'+progress.total:''}<Button size="sm" variant="secondary" isDisabled={canceling} onPress={cancel}>{tr('cancelRemaining')}</Button>{canceling?<span>{tr('wait')}</span>:null}</div>:null}
    {message?<p role="status" className="mt-2 text-sm text-muted">{tr(message)}</p>:null}
    {results.length?<section className="mt-3" aria-label={tr('result')}><h3 className="font-semibold">{tr('result')}</h3><ul className="space-y-2 text-sm">{results.map(result=>{
      const row=resultRows.find(r=>r.id===result.id)
      return <li className="rounded-md border border-hairline p-2" key={result.id}><p className="break-all">{row?.name??result.id} / {row?.game}: {tr(result.status)}</p><p className="text-xs text-muted">{tr('before')}: {bytes(result.before)} | {tr('after')}: {bytes(result.after)} | {tr('delta')}: {bytes(cacheDelta(result.before,result.after))}</p></li>
    })}</ul></section>:null}
  </section>
})
