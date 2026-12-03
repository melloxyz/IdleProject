import { lookup } from 'node:dns/promises'
import { request } from 'node:https'
import { isIP } from 'node:net'
import { pathToFileURL } from 'node:url'

const MAX_HTML = 256 * 1024
const TIMEOUT = 8000
const localSuffix = /(?:^|\.)(?:localhost|local|internal|lan|home|test|invalid|example|onion)$/i
function publicHttps(value, base) {
  if (typeof value !== 'string' || value.length > 2048 || /[\s\\\p{Cc}\p{Cf}]/u.test(value)) return null
  try {
    if (/^(?:https?:)?\/\/[^/?#]*@/i.test(value)) return null
    const url = new URL(value, base)
    if (url.protocol !== 'https:' || url.username || url.password || url.port || isIP(url.hostname) ||
        !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:[a-z]{2,63}|xn--[a-z0-9-]{1,59})$/i.test(url.hostname) ||
        localSuffix.test(url.hostname) || /[\p{Cc}\p{Cf}\p{Cs}]/u.test(decodeURIComponent(url.href))) return null
    url.hash = ''
    return url.href.length <= 2048 ? url : null
  } catch { return null }
}
export function isPublicIPv4(address) {
  if (isIP(address) !== 4) return false
  const [a,b,c] = address.split('.').map(Number)
  return !(a===0 || a===10 || a===127 || a>=224 ||
    (a===100 && b>=64 && b<=127) || (a===169 && b===254) ||
    (a===172 && b>=16 && b<=31) || (a===192 && ((b===0 && (c===0 || c===2)) || b===168 || (b===88 && c===99))) ||
    (a===198 && (b===18 || b===19 || (b===51 && c===100))) || (a===203 && b===0 && c===113))
}
const decode = value => value.replace(/&(?:amp|quot|apos|#39|lt|gt|#x[0-9a-f]{1,6}|#[0-9]{1,7});/gi, entity => {
  const known = { '&amp;':'&', '&quot;':'"', '&apos;':"'", '&#39;':"'", '&lt;':'<', '&gt;':'>' }
  const lower = entity.toLowerCase()
  if (Object.hasOwn(known,lower)) return known[lower]
  const cp = lower.startsWith('&#x') ? parseInt(lower.slice(3,-1),16) : Number(lower.slice(2,-1))
  return cp > 0 && cp <= 0x10ffff && !(cp>=0xd800 && cp<=0xdfff) ? String.fromCodePoint(cp) : '\uFFFD'
})
const priorities = ['og:image:secure_url','og:image','twitter:image','twitter:image:src']
/** Candidate suggestions only: never execute markup, fetch image bytes or publish assets. */
export function discoverCoverCandidates(html,pageUrl) {
  const page=publicHttps(pageUrl)
  if (!page || typeof html !== 'string' || Buffer.byteLength(html)>MAX_HTML) return []
  // Tokenize only static metadata. Ignore comments and raw-text elements.
  const tags=/<!--[\s\S]*?(?:-->|$)|<(?:script|style|textarea|title|template)\b(?:"[^"]*"|'[^']*'|[^'">])*?>[\s\S]*?(?:<\/(?:script|style|textarea|title|template)\s*>|$)|<meta\b(?:"[^"]*"|'[^']*'|[^'">])*?>/gi
  const found=[]
  for (const token of html.matchAll(tags)) {
    if (!/^<meta\b/i.test(token[0])) continue
    const attributes=new Map()
    for(const match of token[0].slice(5,-1).matchAll(/([^\s=/'"<>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>]+)))?/g)) {
      const key=match[1].toLowerCase()
      if(!attributes.has(key)) attributes.set(key,decode(match[2]??match[3]??match[4]??''))
    }
    const key=(attributes.get('property')??attributes.get('name')??'').toLowerCase()
    if(!priorities.includes(key)) continue
    const url=publicHttps(attributes.get('content'),page.href)
    if(!url || /\.(?:svgz?|html?|js|mjs|xml)(?:$)/i.test(url.pathname)) continue
    found.push({source:key,url:url.href})
    if(found.length>=32) break
  }
  const seen=new Set()
  return found.sort((a,b)=>priorities.indexOf(a.source)-priorities.indexOf(b.source))
    .filter(item=>!seen.has(item.url)&&seen.add(item.url)).slice(0,5)
}
async function readMetadata(page) {
  // Pin the connection to a validated public IPv4 address. No redirects, credentials or cookies.
  let timer
  const addresses=await Promise.race([
    lookup(page.hostname,{family:4,all:true}),
    new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('DNS timeout')),TIMEOUT)})
  ]).finally(()=>clearTimeout(timer))
  if(!addresses.length || addresses.some(item=>!isPublicIPv4(item.address))) throw new Error('Non-public DNS target')
  const ip=addresses[0].address
  return new Promise((resolve,reject)=>{
    const req=request(page,{method:'GET',agent:false,family:4,autoSelectFamily:false,
      lookup:(_host,options,callback)=>options.all?callback(null,[{address:ip,family:4}]):callback(null,ip,4),
      headers:{'User-Agent':'IdleProject-Catalog-Curator/1.0','Accept':'text/html','Accept-Encoding':'identity'},
      signal:AbortSignal.timeout(TIMEOUT)},res=>{
      const length=Number(res.headers['content-length'])
      if(res.statusCode!==200 || !/^text\/html(?:;|$)/i.test(res.headers['content-type']??'') ||
          (res.headers['content-encoding'] && res.headers['content-encoding']!=='identity') || length>MAX_HTML){
        res.destroy();reject(new Error('Page must return bounded HTML directly; redirects are not followed'));return
      }
      const chunks=[];let total=0
      res.on('data',chunk=>{total+=chunk.length;if(total>MAX_HTML)res.destroy(new Error('HTML limit exceeded'));else chunks.push(chunk)})
      res.on('error',reject)
      res.on('aborted',()=>reject(new Error('Response aborted')))
      res.on('end',()=>resolve(Buffer.concat(chunks).toString('utf8')))
    })
    req.on('error',reject);req.end()
  })
}
async function main() {
  const page=process.argv.length===3 && /^https:\/\//i.test(process.argv[2]) ? publicHttps(process.argv[2]) : null
  if(!page) throw new Error('Usage: node scripts/catalog-cover.mjs https://official-game.example.com/')
  const candidates=discoverCoverCandidates(await readMetadata(page),page.href)
  console.log(JSON.stringify({page:page.href,candidates,notice:'Review ownership, permission, actual raster bytes and crop before publishing. No image has been downloaded.'},null,2))
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  main().catch(error=>{console.error('Cover discovery failed: '+error.message);process.exitCode=1})
}
