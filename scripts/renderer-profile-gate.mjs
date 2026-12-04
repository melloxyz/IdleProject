import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const keys=['rows','footer','accountLabels','aggregateLabels','received']
function validate(report,variant){
  assert.equal(report.schemaVersion,1)
  assert.equal(report.variant,variant)
  assert.equal(report.sessionCount,4)
  assert.equal(report.sampleCount,40)
  assert.deepEqual(report.phases.map(p=>p.name),['unchanged-labels','changing-labels'])
  for(const phase of report.phases){
    assert.ok(Number.isFinite(phase.elapsedMs)&&phase.elapsedMs>=4000)
    assert.ok(Number.isSafeInteger(phase.minTicks)&&phase.minTicks>=20)
    for(const key of keys)assert.ok(Number.isSafeInteger(phase.counts[key])&&phase.counts[key]>=0)
    assert.equal(phase.counts.received,40)
  }
}
export function compareProfiles(before,after){
  validate(before,'before');validate(after,'after')
  const stableBefore=before.phases[0].counts,stableAfter=after.phases[0].counts
  const changedBefore=before.phases[1].counts,changedAfter=after.phases[1].counts
  for(const counts of [stableBefore,changedBefore]){
    assert.ok(counts.rows>=160&&counts.footer>=40,'Baseline did not exercise expected subscriptions')
    assert.equal(counts.accountLabels+counts.aggregateLabels,0)
  }
  for(const counts of [stableAfter,changedAfter]){
    assert.equal(counts.rows+counts.footer,0,'Metrics-only workload rendered parent controls')
  }
  assert.equal(stableAfter.accountLabels+stableAfter.aggregateLabels,0,'Unchanged formatted values rendered')
  assert.ok(changedAfter.accountLabels>=160&&changedAfter.aggregateLabels>=40,'Changed metrics were not rendered')
  return {before:before.phases.map(p=>({name:p.name,...p.counts})),after:after.phases.map(p=>({name:p.name,...p.counts}))}
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  const [before,after]=process.argv.slice(2)
  const result=compareProfiles(JSON.parse(readFileSync(before,'utf8')),JSON.parse(readFileSync(after,'utf8')))
  const text='RENDERER_PROFILE '+JSON.stringify(result)
  console.log(text)
  if(process.env.GITHUB_STEP_SUMMARY) {
    const {appendFileSync}=await import('node:fs')
    appendFileSync(process.env.GITHUB_STEP_SUMMARY,'### Renderer invocation counts\n\n```json\n'+JSON.stringify(result,null,2)+'\n```\n')
  }
}
