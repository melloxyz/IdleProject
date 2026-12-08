import { SECURITY_POLICY_URL,type SecurityPolicyResult } from '@shared/securityPolicy'

type Ports={allowed:()=>boolean;open:(url:string)=>Promise<void>}

/** Dedicated fixed destination, with no report collection or clipboard capability. */
export function createSecurityPolicyOpener(ports:Ports){
  let pending=false
  return async(...args:unknown[]):Promise<SecurityPolicyResult>=>{
    if(args.length!==0)return 'invalid'
    if(pending)return 'busy'
    if(!ports.allowed())return 'unavailable'
    pending=true
    try{
      await ports.open(SECURITY_POLICY_URL)
      return 'opened'
    }catch{return 'failed'}finally{pending=false}
  }
}
