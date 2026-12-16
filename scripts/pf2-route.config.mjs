import { resolve } from 'node:path'
import base from '../electron.vite.config.ts'
if(process.env.IDLEPROJECT_VERIFY_PF2_ROUTE_BUILD!=='1')throw Error('Explicit PF2 route verification build required')
const fixture=resolve('scripts/pf2-route-fixture.mjs')
const call='await verifyPerformance(mainWindow)'
export default {...base,main:{...base.main,plugins:[{
  name:'idleproject-pf2-route-verification',
  enforce:'pre',
  resolveId(source,importer){
    if(source==='./performanceVerify'&&importer?.replaceAll('\\','/').endsWith('/src/main/index.ts'))return fixture
  },
  transform(code,id){
    if(!id.replaceAll('\\','/').endsWith('/src/main/index.ts'))return
    if(code.split(call).length!==2)throw Error('PF2 verification call drift')
    if(code.includes('function startMetricsScheduler():'))return code.replace(call,'const stopMetrics=startMetricsScheduler(); try { '+call+' } finally { stopMetrics() }')
    // PF1 comparator: reuse its inline normal-startup scheduler verbatim.
    const start=code.indexOf('  const metricsInterval=setInterval(() => {')
    const end=code.indexOf("  app.once('will-quit',()=>{clearInterval(metricsInterval);resetMetrics()})",start)
    if(start<0||end<0||code.indexOf('  const metricsInterval=setInterval(() => {',start+1)!==-1)throw Error('PF1 scheduler anchor drift')
    const scheduler=code.slice(start,end)
    return code.replace(call,scheduler+'\ntry { '+call+' } finally { clearInterval(metricsInterval); resetMetrics() }')
  }
},...base.main.plugins]}}
