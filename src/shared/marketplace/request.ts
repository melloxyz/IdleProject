export type MarketplaceInstallRequest=Readonly<{kind:'install';id:string;sha256:string;catalogDigest:string;previousDigest:string|null}>
const hash=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9]{64}$/.exec(x)?.[0]===x
export function validateMarketplaceInstall(value:unknown):value is MarketplaceInstallRequest{
  if(!value||typeof value!=='object'||Array.isArray(value))return false
  const v=value as Record<string,unknown>
  return Object.keys(v).length===5&&['kind','id','sha256','catalogDigest','previousDigest'].every(k=>Object.hasOwn(v,k))&&v.kind==='install'&&typeof v.id==='string'&&/^[a-z][a-z0-9-]{0,31}\.[a-z][a-z0-9-]{0,31}$/.exec(v.id)?.[0]===v.id&&hash(v.sha256)&&hash(v.catalogDigest)&&(v.previousDigest===null||hash(v.previousDigest))
}
