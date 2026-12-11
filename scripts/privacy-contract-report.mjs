// A bounded runtime evidence report, not a universal privacy guarantee.
export function privacyContractReport(input){
  const platform=['win32','linux','darwin'].includes(input.platform)?input.platform:'unknown'
  const arch=['x64','arm64'].includes(input.arch)?input.arch:'unknown'
  const safeVersion=v=>typeof v==='string'&&/^\d+\.\d+\.\d+(?:-[a-zA-Z0-9.-]+)?$/.test(v)?v:'unknown'
  const version=safeVersion(input.version),electronVersion=safeVersion(input.electronVersion)
  const provider=input.provider
  const backend=platform==='linux'?['basic_text','gnome_libsecret','kwallet','kwallet5','kwallet6','unknown']:['not-applicable']
  const providerValid=typeof provider?.available==='boolean'&&backend.includes(provider.legacyBackend)&&provider.assurance===(!provider.available?'unavailable':platform==='linux'?'unverified':'platform-available')
  const f=input.fixtureVerified===true
  const outputs=f&&input.outputScanVerified===true
  const restart=input.privacyRestartVerified===true&&input.packaged===false
  const persistence=input.persistenceVerified===true
  const flags=[f,f,f,f,f,f,restart&&input.catalogRestartVerified===true,f,f,f,f&&restart,outputs,outputs,outputs&&input.importVerified===true,outputs,outputs&&persistence&&restart&&providerValid&&input.importVerified===true]
  const checks=flags.map((passed,i)=>({id:'PRIV-'+String(i+1).padStart(2,'0'),status:passed?'pass':'not-run'}))
  const durationMs=Number.isFinite(input.durationMs)&&input.durationMs>=0?input.durationMs:null
  const identity=platform!=='unknown'&&arch!=='unknown'&&version!=='unknown'&&electronVersion!=='unknown'&&typeof input.packaged==='boolean'&&durationMs!==null
  return {schemaVersion:1,suite:'account-privacy-contracts',platform,arch,version,electronVersion,packaged:input.packaged===true,durationMs,provider:providerValid?{available:provider.available,legacyBackend:provider.legacyBackend,assurance:provider.assurance}:null,ok:identity&&input.shutdownVerified===true&&checks.every(c=>c.status==='pass'),checks}
}
