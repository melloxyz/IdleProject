import {lstatSync, realpathSync, readdirSync} from 'node:fs'
import {basename, dirname, isAbsolute} from 'node:path'
import {tmpdir} from 'node:os'

export function inspectorAllowed(command,mode,flag) {
  return command==='serve' && mode==='development' && flag==='1'
}
export function assertFreshProfile(directory) {
  if(typeof directory!=='string'||!isAbsolute(directory)||!/^idleproject-di1-[a-zA-Z0-9]{6}$/.test(basename(directory))) throw new Error('DI1 requires a fresh dedicated temporary profile')
  const stat=lstatSync(directory)
  if(!stat.isDirectory()||stat.isSymbolicLink()||dirname(realpathSync(directory))!==realpathSync(tmpdir())||readdirSync(directory).length!==0) throw new Error('DI1 requires an empty dedicated temporary profile')
}
export function launchEnvironment(source,profileDirectory) {
  const clean=Object.fromEntries(Object.entries(source).filter(([key])=>{
    const upper=key.toUpperCase()
    return !/^(ELECTRON_|IDLEPROJECT_VERIFY_|IDLEPROJECT_UI_INSPECTOR$|IDLEPROJECT_DI1_FIXTURE$|NODE_ENV_ELECTRON_VITE$|NODE_ENV$|NO_SANDBOX$|REMOTE_DEBUGGING_PORT$|V8_INSPECTOR_(?:BRK_)?PORT$|PORTABLE_EXECUTABLE_DIR$|NODE_OPTIONS$)/.test(upper)
  }))
  return {...clean,IDLEPROJECT_UI_INSPECTOR:'1',PORTABLE_EXECUTABLE_DIR:profileDirectory}
}
function replaceOne(source,needle,replacement) {
  const first=source.indexOf(needle)
  if(first<0||source.indexOf(needle,first+needle.length)>=0) throw new Error('DI1 stage boundary changed; review the dev-only transform')
  return source.replace(needle,replacement)
}
export function markStage(source) {
  let result=replaceOne(source,'<section ref={ref}','<section ref={ref} data-di1-stage=""')
  result=replaceOne(result,'key={account.id}', 'key={account.id} data-di1-native-frame={extension?.dashboard&&companionId===account.id&&companionGeometry?undefined:""}')
  return replaceOne(result,'className="flex h-[30px] items-center gap-2 px-2"','data-di1-stage-header="" className="flex h-[30px] items-center gap-2 px-2"')
}
