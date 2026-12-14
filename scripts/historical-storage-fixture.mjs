import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import {randomBytes} from 'node:crypto'
import {fileURLToPath} from 'node:url'
const __dirname=path.dirname(fileURLToPath(import.meta.url))
const root = process.argv[2]
if (!root || !fs.statSync(root).isDirectory()) throw Error('fixture root required')
const client=fs.readFileSync(path.join(__dirname,'historical-storage-client.js'),'utf8')
const nonce = randomBytes(18).toString('hex')
const phases = new Set(['seed-A','seed-B','seed-C','empty-C','check-B','after-empty-C','after-check-B','audit-empty-A','audit-check-B','audit-empty-C'])
const tracing = process.env.IP_HISTORICAL_TRACE === '1'
const traceStages = new Set(['initial','inspect','local','db','cache','worker-register','worker-ready','final','report','error'])
let traceCount=0
const trace=(p,stage)=>{if(tracing&&traceCount<300){traceCount++;console.log('IP_TRACE '+(phases.has(p)?p:'inactive')+' '+stage)}}
const phase = () => fs.readFileSync(path.join(root,'phase.txt'),'utf8').trim()
const marker = p => nonce+'-'+p.slice(-1)
const cookie = req => (req.headers.cookie||'').split(/;\s*/).filter(c=>c.startsWith('ip_probe=')).map(c=>c.slice(9))
const send = (res,code,body,headers={}) => {res.writeHead(code,{'Cache-Control':'no-store',...headers});res.end(body)}
const server=http.createServer((req,res)=>{
 try{
  const u=new URL(req.url,'http://127.0.0.1'), p=phase()
  if(tracing&&req.method==='GET'&&u.pathname==='/trace'&&u.searchParams.get('phase')===p&&phases.has(p)&&traceStages.has(u.searchParams.get('stage'))){
   trace(p,'client-'+u.searchParams.get('stage'))
   return send(res,204,'')
  }
  if(!phases.has(p))return send(res,503,'no active stage')
  if(req.method==='GET'&&u.pathname==='/')trace(p,'page')
  if(req.method==='GET'&&u.pathname==='/fixture.js')trace(p,'script')
  if(req.method==='GET'&&u.pathname==='/worker.js')trace(p,'worker')
  if(req.method==='POST'&&u.pathname==='/report')trace(p,'report')
  if(req.method==='GET'&&u.pathname==='/worker.js')return send(res,200,'self.addEventListener("install",()=>self.skipWaiting()); self.addEventListener("activate",e=>e.waitUntil(self.clients.claim()));',{'Content-Type':'application/javascript'})
  if(req.method==='GET'&&u.pathname==='/'){
   const values=cookie(req), isSeed=p.startsWith('seed-'), isEmpty=(p.startsWith('empty-')||(p.startsWith('after-empty-')||p.startsWith('audit-empty-')))
   const initial=(isSeed||isEmpty)?values.length===0:values.length===1&&values[0]===marker(p)
   const page='<!doctype html><meta charset="utf-8"><title>Disposable session fixture</title><p id="status">Checking synthetic storage</p><script>window.fixture='+JSON.stringify({phase:p,expected:marker(p),initial,trace:tracing})+';</script><script src="/fixture.js"></script>'
   return send(res,200,page,{'Content-Type':'text/html; charset=utf-8',...(isSeed?{'Set-Cookie':'ip_probe='+marker(p)+'; HttpOnly; Path=/; Max-Age=3600; SameSite=Strict'}:{})})
  }
  if(req.method==='GET'&&u.pathname==='/fixture.js')return send(res,200,client,{'Content-Type':'application/javascript'})
  if(req.method==='POST'&&u.pathname==='/report'&&u.searchParams.get('phase')===p){
   let body='',tooLarge=false
   req.on('data',b=>{if(body.length+b.length>1024)tooLarge=true;else body+=b.toString()})
   req.on('end',()=>{
    try {
     const v=cookie(req), c=(p.startsWith('empty-')||(p.startsWith('after-empty-')||p.startsWith('audit-empty-')))?v.length===0:v.length===1&&v[0]===marker(p)
     const data=JSON.parse(body);const result={phase:p,storage:!tooLarge&&data.ok===true,cookie:c,diagnostic:{stage:data.stage,failure:data.failure,checks:data.checks}}
     result.ok=result.storage&&result.cookie
     fs.writeFileSync(path.join(root,p+'.json'),JSON.stringify(result),{flag:'wx'})
     send(res,result.ok?200:409,result.ok?'pass':'fail')
    } catch {send(res,409,'duplicate or invalid report')}
   })
   return
  }
  send(res,404,'not found')
 }catch{send(res,500,'fixture failure')}
})
server.listen(0,'127.0.0.1',()=>fs.writeFileSync(path.join(root,'port.txt'),String(server.address().port),{flag:'wx'}))
const stop=setInterval(()=>{if(fs.existsSync(path.join(root,'stop.txt'))){clearInterval(stop);server.close(()=>process.exit(0));server.closeAllConnections()}},250)
