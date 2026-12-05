import { MARKETPLACE_REPOSITORY } from '@shared/marketplace/catalog'
import { marketplaceTrustLimits } from './trust'

export const MARKETPLACE_BUNDLE_URL='https://raw.githubusercontent.com/'+MARKETPLACE_REPOSITORY+'/main/catalog/signed-v1.json'
export class MarketplaceTransportError extends Error {}
export async function requestMarketplaceBundle(fetcher:typeof fetch=fetch):Promise<Buffer>{
  const limit=marketplaceTrustLimits.bundleBytes
  const response=await fetcher(MARKETPLACE_BUNDLE_URL,{
    redirect:'error',credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store',signal:AbortSignal.timeout(10_000)
  })
  if(response.status!==200||!response.body||response.redirected||(response.url&&response.url!==MARKETPLACE_BUNDLE_URL)||Number(response.headers.get('content-length'))>limit){
    await response.body?.cancel().catch(()=>undefined)
    throw new MarketplaceTransportError('Marketplace response rejected')
  }
  const reader=response.body.getReader(), bytes=Buffer.alloc(limit)
  let offset=0
  try{
    for(;;){
      const part=await reader.read()
      if(part.done)return bytes.subarray(0,offset)
      if(offset+part.value.byteLength>limit)throw new MarketplaceTransportError('Marketplace response exceeds limit')
      bytes.set(part.value,offset);offset+=part.value.byteLength
    }
  }finally{await reader.cancel().catch(()=>undefined);reader.releaseLock()}
}
