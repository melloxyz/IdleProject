import {createHash,createPublicKey,type KeyObject} from 'node:crypto'

// Public Ed25519 SPKI from the reviewed initial signing ceremony.
// This is deliberately not configurable by the renderer, environment, disk or network.
export const MARKETPLACE_ROOT_SHA256='dc638fa1c6e12b9f0038e89cea189fb8b881d192520fad2a5a8c3cdc76af351b'
const ROOT_DER_BASE64='MCowBQYDK2VwAyEAgbtYYfQDQ3WYpCsVj2B8Bf0LNIPX9JHzziVzZOWnSUY='
export function createPinnedMarketplaceRoot():KeyObject{
  const der=Buffer.from(ROOT_DER_BASE64,'base64')
  if(der.length!==44||createHash('sha256').update(der).digest('hex')!==MARKETPLACE_ROOT_SHA256)throw Error('Marketplace root fingerprint mismatch')
  const root=createPublicKey({key:der,format:'der',type:'spki'})
  if(root.asymmetricKeyType!=='ed25519'||!root.export({format:'der',type:'spki'}).equals(der))throw Error('Invalid pinned Marketplace root')
  return root
}
