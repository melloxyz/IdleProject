import assert from 'node:assert/strict'
import { readFileSync,appendFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
const median=a=>{const s=[...a].sort((x,y)=>x-y);return s[Math.floor(s.length/2)]}
const p95=a=>a.length?[...a].sort((x,y)=>x-y)[Math.ceil(a.length*.95)-1]:null
export function summarizeCompanion(report){
  assert.equal(report.schemaVersion,1);assert.equal(report.sessionCount,4)
  assert.deepEqual(report.phases.map(p=>p.name),['closed','default-5000','fast-1000'])
  const summary=report.phases.map(p=>{
    assert.ok(Number.isFinite(p.elapsedMs)&&p.elapsedMs>=125000)
    assert.ok(Number.isSafeInteger(p.minTicks)&&p.minTicks>=750)
    assert.equal(p.samples.length,125)
    for(const s of p.samples)for(const key of ['cpu','workingSetMiB','ipcMs'])assert.ok(Number.isFinite(s[key])&&s[key]>=0)
    for(const r of p.reads){assert.ok(Number.isFinite(r.at)&&Number.isFinite(r.durationMs)&&r.durationMs>=0);assert.equal(typeof r.inventory,'boolean');assert.equal(typeof r.market,'boolean');assert.ok(!(r.inventory&&r.market))}
    for(const key of ['inventoryOpens','marketOpens','historyOpens'])assert.ok(Number.isSafeInteger(p[key])&&p[key]>=0)
    const scans=p.reads.filter(r=>r.inventory),markets=p.reads.filter(r=>r.market)
    for(const [rows,interval] of [[scans,15000],[markets,60000]])for(let i=1;i<rows.length;i++)assert.ok(rows[i].at-rows[i-1].at>=interval,'Scan cadence violated')
    if(p.name==='closed')assert.equal(p.reads.length+p.inventoryOpens+p.marketOpens+p.historyOpens,0)
    else{
      assert.ok(p.reads.length>=12,'Automatic polling not exercised')
      assert.ok(p.inventoryOpens>=2&&p.marketOpens>=1,'Repeated inventory/RMT not exercised')
      assert.ok(p.inventoryOpens<=Math.ceil(p.elapsedMs/15000)+2&&p.marketOpens<=Math.ceil(p.elapsedMs/60000)+2,'Excess scan opens')
      assert.equal(p.marketOpens,p.historyOpens)
      // A sample can straddle the phase boundary; only completed broker reads are counted.
      assert.ok(Math.abs(scans.length-p.inventoryOpens)<=1&&Math.abs(markets.length-p.marketOpens)<=1,'Native scan count diverged')
    }
    return {name:p.name,elapsedMs:p.elapsedMs,minTicks:p.minTicks,readCount:p.reads.length,inventoryOpens:p.inventoryOpens,marketOpens:p.marketOpens,readP95Ms:p95(p.reads.map(r=>r.durationMs)),cpuMedian:median(p.samples.map(s=>s.cpu)),workingSetPeakMiB:Math.max(...p.samples.map(s=>s.workingSetMiB)),ipcP95Ms:p95(p.samples.map(s=>s.ipcMs))}
  })
  assert.ok(summary[2].readCount>summary[1].readCount,'Fast cadence did not increase polling')
  return summary
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  const summary=summarizeCompanion(JSON.parse(readFileSync(process.argv[2],'utf8')))
  console.log('COMPANION_SUSTAINED '+JSON.stringify(summary))
  if(process.env.GITHUB_STEP_SUMMARY)appendFileSync(process.env.GITHUB_STEP_SUMMARY,'### Companion sustained measurements\n\n```json\n'+JSON.stringify(summary,null,2)+'\n```\n')
}
