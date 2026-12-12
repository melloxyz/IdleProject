import {spawn,execFileSync} from 'node:child_process'
import {readFile,writeFile} from 'node:fs/promises'
import {resolve} from 'node:path'
import {parsePrivacyEvidence,parseRevocationEvidence,makeSourceReport,classifySecurityFailure} from './source-security-evidence.mjs'

const [destination,...extra]=process.argv.slice(2)
if(!destination||extra.length||!['win32','linux'].includes(process.platform)||process.arch!=='x64')throw Error('Expected source security evidence destination on x64 Windows/Linux')
const git=(...args)=>execFileSync('git',args,{encoding:'utf8',windowsHide:true}).trim()
const version=JSON.parse(await readFile(new URL('../package.json',import.meta.url),'utf8')).version
const snapshot=()=>({commit:git('rev-parse','HEAD'),status:git('--no-optional-locks','status','--porcelain=v1','--untracked-files=all')})
const initial=snapshot()
const identity={version,commit:initial.commit,platform:process.platform,arch:process.arch,clean:initial.status===''}
if(process.env.GITHUB_ACTIONS==='true'&&(!identity.clean||identity.commit!==process.env.GITHUB_SHA))throw Error('Hosted source identity is not exact and clean')
async function run(script,parse){
  const child=spawn(process.execPath,[resolve('scripts',script)],{stdio:['ignore','pipe','pipe'],windowsHide:true,detached:process.platform!=='win32'})
  const output=[],errors=[],limit=8*1024*1024
  let size=0,overflow=false,timedOut=false
  const stop=()=>{
    if(!child.pid)return
    try{
      if(process.platform==='win32')execFileSync('taskkill',['/PID',String(child.pid),'/T','/F'],{stdio:'ignore',timeout:15000,windowsHide:true})
      else process.kill(-child.pid,'SIGKILL')
    }catch{child.kill()}
  }
  for(const stream of [child.stdout,child.stderr])stream.on('data',b=>{size+=b.length;if(size>limit){if(!overflow){overflow=true;stop()}}else (stream===child.stdout?output:errors).push(b)})
  const timeout=setTimeout(()=>{timedOut=true;stop()},12*60*1000)
  try{
    const code=await new Promise((ok,reject)=>{child.once('error',reject);child.once('close',ok)})
    if(code!==0||timedOut||overflow)throw Error(script+' failed (exit '+code+'; timeout='+timedOut+'; outputLimit='+overflow+'; category='+classifySecurityFailure(Buffer.concat(errors).toString('utf8'))+')')
    const evidence=parse(Buffer.concat(output).toString('utf8'))
    console.log(script+' evidence PASS')
    return evidence
  }finally{clearTimeout(timeout)}
}
const privacy=await run('verify-isolation.mjs',out=>parsePrivacyEvidence(out,identity,false))
const revocation=await run('verify-revocation-restart.mjs',parseRevocationEvidence)
const after=snapshot()
if(after.commit!==initial.commit||after.status!==initial.status)throw Error('Source identity changed during security run')
const report=makeSourceReport(identity,privacy,revocation)
await writeFile(resolve(destination),JSON.stringify(report)+'\n',{flag:'wx'})
console.log(JSON.stringify(report))
