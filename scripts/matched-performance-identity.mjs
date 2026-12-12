const sha=v=>typeof v==='string'&&/^[a-f0-9]{40}$/.test(v)
export function selectComparisonIdentity({commit,status,baseline,githubActions,runnerEnvironment,githubSha,scenario,isAncestor}){
 if(!sha(commit)||typeof status!=='string'||!['idle','core','companion'].includes(scenario))throw Error('Invalid comparison checkout identity')
 if(githubActions==='true'||baseline!==undefined){
  if(githubActions!=='true'||runnerEnvironment!=='github-hosted'||githubSha!==commit||status!==''||!sha(baseline)||baseline===commit||isAncestor!==true||scenario==='idle')throw Error('Matched hosted comparison requires clean exact candidate and distinct ancestor')
  return {baseline,candidate:commit,localOnly:false}
 }
 return {baseline:commit,candidate:commit,localOnly:true}
}
export function publicBenchmarkFailure(output){
 const lines=String(output).split(/\r?\n/)
 for(const line of lines){
  const m=/^(?:Isolation verification failed )?Error: Sustained window visibility mismatch: (visible|hidden); observed=(visible|hidden|minimized|destroyed)$/.exec(line)
  if(!m)continue
  const result={category:'window-visibility',phase:m[1],observed:m[2]}
  const diagnostic=lines.find(l=>l.startsWith('Sustained window diagnostic: '))
  if(diagnostic)try{
   const d=JSON.parse(diagnostic.slice('Sustained window diagnostic: '.length))
   if(d.phase===m[1]&&Number.isInteger(d.completedSamples)&&d.completedSamples>=0&&d.completedSamples<120&&Array.isArray(d.events)&&d.events.length<=32&&d.events.every(e=>['show','hide','minimize','restore','close','closed'].includes(e)))return {...result,completedSamples:d.completedSamples,events:d.events}
  }catch{/* No raw diagnostic in public output. */}
  return result
 }
 if(lines.some(l=>/^Error: Companion verification failed: 1; isolation; stage=ui(?:; check=[a-z-]+)?$/.test(l)))return {category:'companion-ui'}
 if(lines.some(l=>/^Isolation verification stage: performance$/.test(l)))return {category:'core-performance'}
 return {category:'unclassified'}
}
