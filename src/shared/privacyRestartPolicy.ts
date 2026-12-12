// The filesystem guard is a separate mandatory check before any profile is assigned.
export type PrivacyRestartInvocation={
  verifying:boolean;result:string|undefined;phase:string|undefined;packaged:boolean
  profileProvided:boolean;portable:boolean;otherPhase:boolean;nonce:string|undefined;version:string
}
export type PrivacyRestartMarker={nonce:string;url:string;phase:string;version:string;packaged:boolean;portable:boolean}
export function validatePrivacyRestartInvocation(i:PrivacyRestartInvocation):boolean{
  return i.verifying&&i.result==='1'&&['seed','interrupt','check'].includes(i.phase??'')&&!i.otherPhase&&
    typeof i.nonce==='string'&&i.nonce.length===32&&/^[a-f0-9]{32}$/.test(i.nonce)&&
    (i.portable?i.packaged&&!i.profileProvided:i.profileProvided)
}
export function validatePrivacyRestartMarker(value:unknown,i:PrivacyRestartInvocation):value is PrivacyRestartMarker{
  if(!validatePrivacyRestartInvocation(i)||!value||typeof value!=='object'||Array.isArray(value))return false
  const m=value as Record<string,unknown>
  if(Object.keys(m).sort().join(',')!=='nonce,packaged,phase,portable,url,version'||m.nonce!==i.nonce||
    m.version!==i.version||m.phase!==i.phase||m.packaged!==i.packaged||m.portable!==i.portable||
    typeof m.url!=='string')return false
  const port=/^http:\/\/127\.0\.0\.1:([1-9]\d{0,4})\/$/.exec(m.url)
  return !!port&&port[0]===m.url&&Number(port[1])<=65535
}
