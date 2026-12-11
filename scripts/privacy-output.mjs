import {readFile,mkdtemp,mkdir,rm,lstat} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'


// Use the existing short, nested profile contract; never broaden the app guard.
export async function createPrivacyVerificationProfile(){
  const root=await mkdtemp(join(tmpdir(),'ip-iso-'))
  try{
    const profile=join(root,'profile')
    await mkdir(profile)
    return {root,profile}
  }catch(error){await rm(root,{recursive:true,force:true});throw error}
}
// Only fixed categories may cross the output boundary on an unsuccessful run.
export function privacyFailureReason(streams){
  const combined=streams.join('\n')
  if(combined.includes('Unsafe privacy fixture profile')||combined.includes('Missing privacy fixture profile'))return 'privacy-profile'
  if(combined.includes('AS2 fixture:')||combined.includes('AS2 fixture timeout:')||combined.includes('AS2 fixture failed'))return 'privacy-assertion'
  if(combined.includes('Isolation verification failed'))return 'isolation'
  return 'unclassified'
}


// Both files are mandatory and independently bounded. They are created exclusively
// by the actual Electron process, never by the launcher or the evidence consumer.
export async function readPortableVerificationOutput(root){
  const streams=[]
  let total=0
  for(const name of ['as2-portable-stdout.log','as2-portable-stderr.log']){
    const path=join(root,name)
    const stat=await lstat(path)
    if(!stat.isFile()||stat.isSymbolicLink()||stat.size>8*1024*1024)throw Error('Invalid Portable verification output')
    const bytes=await readFile(path)
    total+=bytes.length
    if(total>8*1024*1024||bytes.length!==stat.size)throw Error('Invalid Portable verification output size')
    streams.push(bytes.toString('utf8'))
  }
  return streams
}

// Capture only isolated verification output. Never persist or print synthetic values.
export async function verifyPrivacyOutput(root,streams){
  const markers=JSON.parse(await readFile(join(root,'as2-output-markers.json'),'utf8'))
  if(!Array.isArray(markers)||markers.length!==21||new Set(markers).size!==21||markers.some(v=>typeof v!=='string'||!/^as2-[a-f0-9]{48}$/.test(v)))throw Error('Missing synthetic output controls')
  const forms=markers.flatMap(v=>[v,encodeURIComponent(v),JSON.stringify(v).slice(1,-1),Buffer.from(v).toString('base64'),Buffer.from(v).toString('base64url')])
  for(const stream of streams)if(forms.some(v=>stream.includes(v)))throw Error('Synthetic credential in process output')
  if(!forms.some(v=>('test '+markers[0]).includes(v)))throw Error('Output detection control failed')
  console.log('AS2 stdout/stderr synthetic marker scan PASS')
}
export function captureVerification(child){
  const buffers=[[],[]]
  let size=0,overflow=false
  for(const [index,stream] of [child.stdout,child.stderr].entries())stream.on('data',bytes=>{
    size+=bytes.length
    if(size>8*1024*1024){overflow=true;child.kill();return}
    buffers[index].push(bytes)
  })
  return ()=>{
    if(overflow)throw Error('Verification output exceeds limit')
    return buffers.map(parts=>Buffer.concat(parts).toString('utf8'))
  }
}

// Evidence must be emitted exactly once by the actual Electron fixture.
const requiredChecks=['login','four-partitions','http-only','storage','service-worker','stale-worker','popup-frame','oauth-callback','reorder-navigation','close-reopen','active-output-privacy','clear-session','in-flight-network','cleanup-failure-retry','delete-account','delete-tab','scanner-control','workspace-ipc-diagnostics']
export function verifyPrivacyFixtureReport(streams,expected){
  const fail=()=>{throw Error('Privacy fixture evidence incomplete or invalid')}
  if(!Array.isArray(streams)||streams.length!==2||streams.some(v=>typeof v!=='string'))fail()
  const found=[]
  for(const [index,stream] of streams.entries()){
    for(const line of stream.split(/\r?\n/)){
      if(!line.includes('account-privacy-fixture'))continue
      let value
      try{value=JSON.parse(line)}catch{fail()}
      if(index!==0||value?.suite!=='account-privacy-fixture')fail()
      found.push(value)
    }
  }
  if(found.length!==1)fail()
  const r=found[0]
  if(r.schemaVersion!==1||r.ok!==true||r.platform!==expected.platform||r.arch!==expected.arch||r.version!==expected.version||typeof r.electronVersion!=='string'||!/^\d+\.\d+\.\d+$/.test(r.electronVersion)||
    !Number.isFinite(r.durationMs)||r.durationMs<0||!Array.isArray(r.checks)||r.checks.length!==requiredChecks.length||
    new Set(r.checks).size!==requiredChecks.length||requiredChecks.some(id=>!r.checks.includes(id)))fail()
  return true
}
