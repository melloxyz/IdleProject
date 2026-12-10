const backends = ['basic_text','gnome_libsecret','kwallet','kwallet5','kwallet6','unknown'] as const
/** The Linux selected backend describes legacy safeStorage, not proof of async protection. */
export function classifyWorkspaceCrypto(platform:string,available:boolean,backend:unknown){
  const legacyBackend=platform==='linux'?(backends.find(v=>v===backend)??'unknown'):'not-applicable'
  const assurance=!available?'unavailable':platform==='win32'||platform==='darwin'?'platform-available':'unverified'
  return {available,legacyBackend,assurance}
}
