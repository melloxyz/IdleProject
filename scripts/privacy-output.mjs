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
const uiChecks=[
  ['RMT cards with decoded sprite','rmt-sprites'],['RMT sprite and public-ID backpack category','rmt-sprites'],['automatic delayed RMT history','rmt-history'],['RMT read restores both layers without trade','rmt-history'],['RMT scope renewed consent','rmt-consent'],['RMT package update','rmt-consent'],['RMT lease released','rmt-lease'],['capture opening shows real rows','capture-rows'],['capture sprite decoded','capture-rows'],['capture lease released','capture-lease'],['native view visible before capture','native-visibility'],['v7 hidden settings unavailable','native-visibility'],['v7 observes native states','native-state'],['v7 closed lease','native-lease'],['v8 closed lease','native-lease'],['v8 VIP observed','native-state'],['capture enabled observed','native-state'],['capture disabled observed','native-state'],['native control ','native-control'],['rendered artwork ','catalog-artwork'],['artwork decode ','catalog-artwork'],['artwork IPC ','catalog-artwork'],['Companion reopened','companion-lifecycle'],['Companion close on stop','companion-lifecycle'],['Companion HUD read','companion-read'],['Companion second HUD','companion-read'],['Companion stale revoked data','companion-revocation'],['AS3 native revoke while read pending','mod-revocation'],['AS3 native revoked consent persisted','mod-revocation'],['AS3 native write review revoked','mod-revocation'],['F6 modal initial focus ','support-focus'],['F6 restores trigger focus ','support-focus']
]
export const uiFailureCategories=Object.freeze([...new Set(uiChecks.map(([,category])=>category))])
function uiFailureCheck(output){
  for(const line of output.split(/\r?\n/)){
    const match=/Error: E2E(?: timeout)?: (.*)$/.exec(line)
    if(!match)continue
    for(const [label,category] of uiChecks)if(label.endsWith(' ')?match[1].startsWith(label):match[1]===label)return category
  }
  return null
}
export function privacyFailureReason(streams){
  const combined=streams.join('\n')
  if(combined.includes('Unsafe privacy fixture profile')||combined.includes('Missing privacy fixture profile'))return 'privacy-profile'
  if(combined.includes('AS2 fixture:')||combined.includes('AS2 fixture timeout:')||combined.includes('AS2 fixture failure stage:')||combined.includes('AS2 fixture infrastructure error at')||combined.includes('AS2 fixture cleanup incomplete')){
    // Never echo captured strings. Only return constants from the test contract.
    const stages=['startup','create-accounts','storage','active-output-privacy','popup','oauth-callback','frame','reorder-navigation','reopen','clear-session','in-flight-network','cleanup-failure-retry','delete-account','delete-tab','projection','cleanup',...Array.from({length:4},(_,i)=>['login-','storage-read-','cookie-read-','negative-token-'].map(prefix=>prefix+(i+1))).flat()]
    const stage=stages.find(value=>combined.split(/\r?\n/).some(line=>line==='AS2 fixture failure stage: '+value))
    const labels=[
      ...['form','post','post-rejected','web-storage','indexed-db','cache-storage','worker','auth-request','auth-rejected','unknown'].map(value=>['synthetic login phase '+value,'login-'+value]),
      ...['values','indexed-db','cache-storage','mismatch','unknown'].map(value=>['state read phase '+value,'state-'+value]),
      ...['native fixture view','popup loaded','OAuth callback loaded','foreign origin frame','clear popup loaded','worker positive write','neighbor network request reached server','neighbor network write','target network request reached server'].map(value=>[value,'timeout-'+value.replaceAll(' ','-').toLowerCase()]),
      ...['four distinct partitions','server-side positive controls','exact HttpOnly account cookie','wrong account bearer rejected','persisted evidence missing','actual export failed','support save failed','public adapter failed','transport redirect policy or wire evidence missing','popup retained only correct session','OAuth redirect positive controls','OAuth callback partition','cross-origin storage boundary','foreign navigation storage','foreign navigation auth','clear session retained authentication or stale worker/network data','clear acknowledged failure or injection missed','failed clear did not remain closed','failed clear lost durable intent','failed clear could reopen','retry retained authentication','removed partition retained authentication or storage','workspace IPC or diagnostics marker'].map(value=>[value,value.replaceAll(' ','-').replaceAll('/','-').toLowerCase()]),
      ...['workspace','export','diagnostics','support','egress'].map(value=>['private marker in '+value,'marker-'+value])
    ]
    const label=labels.find(([value])=>combined.includes('AS2 fixture: '+value)||combined.includes('AS2 fixture timeout: '+value))
    return 'privacy-assertion'+(stage?'; stage='+stage:'')+(label?'; check='+label[1]:'')
  }
  if(combined.includes('Isolation verification failed')){
    const stage=['upgrade','persistence','load','shell','performance','catalog-restart','privacy-restart','privacy','ui','core-security','extension-registry','extension-isolation','capability-broker','pokeidle-hud','isolation'].find(value=>combined.split(/\r?\n/).includes('Isolation verification stage: '+value))
    const check=stage==='ui'?uiFailureCheck(combined):null
    return 'isolation'+(stage?'; stage='+stage:'')+(check?'; check='+check:'')
  }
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
