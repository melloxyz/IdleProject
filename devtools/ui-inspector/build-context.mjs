// Capture only non-sensitive build identity in the dedicated Vite config.
import {execFileSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {safeBuildContext} from './metadata.mjs'
export function buildContext(root){
  let version=null,commit=null,dirty=null
  try{version=JSON.parse(readFileSync(join(root,'package.json'),'utf8')).version}catch{/* unknown */}
  const git=args=>execFileSync('git',args,{cwd:root,encoding:'utf8',timeout:2000,maxBuffer:131072,stdio:['ignore','pipe','ignore'],windowsHide:true}).trim()
  try{commit=git(['rev-parse','HEAD'])}catch{/* unknown */}
  try{dirty=git(['status','--porcelain','--untracked-files=normal']).length>0}catch{/* unknown */}
  return safeBuildContext({version,commit,dirty})
}
