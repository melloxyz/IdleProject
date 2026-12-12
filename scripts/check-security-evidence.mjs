import {readFile,readdir,lstat,mkdtemp,writeFile,rm} from 'node:fs/promises'
import {resolve,join,basename} from 'node:path'
import {tmpdir} from 'node:os'
import {execFileSync} from 'node:child_process'
import {verifySourceEvidence,verifyArtifactEvidence,expectedArtifacts} from './artifact-security-gate.mjs'
import {parseChecksumManifest,verifyAttestation} from './release-trust.mjs'
import {verifyArtifactRuntimeEvidence} from './artifact-runtime-evidence.mjs'
import {verifyCatalogTransitionEvidence} from './catalog-transition-evidence.mjs'

const [mode,dir,checksum,baselineTag,baselineSha,baselineChecksum,...extra]=process.argv.slice(2)
if(!dir||extra.length||!['source','runtime','catalog','distribution'].includes(mode)||(mode==='source'&&checksum)||(mode==='runtime'&&(!checksum||baselineTag))||(['catalog','distribution'].includes(mode)&&(!checksum||!baselineTag||!baselineSha||!baselineChecksum)))throw Error('Usage: check-security-evidence.mjs source <directory> | runtime <directory> <SHA256SUMS.txt> | catalog/distribution <directory> <SHA256SUMS.txt> <previous-tag> <previous-commit> <previous-SHA256SUMS.txt>')
const version=JSON.parse(await readFile(new URL('../package.json',import.meta.url),'utf8')).version
const sha=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim()
if(process.env.GITHUB_ACTIONS==='true'&&sha!==process.env.GITHUB_SHA)throw Error('Security evidence checkout mismatch')
const root=resolve(dir)
const expected=mode==='source'?['source-security-Linux','source-security-Windows']:Object.keys(expectedArtifacts(version)).map(id=>(mode==='runtime'?'artifact-runtime-':mode==='catalog'?'catalog-transition-':'artifact-security-')+id)
const file=mode==='source'?'source-security.json':mode==='runtime'?'artifact-runtime.json':mode==='catalog'?'catalog-transition.json':'artifact-security.json'
const actual=(await readdir(root)).sort()
if(JSON.stringify(actual)!==JSON.stringify([...expected].sort()))throw Error('Missing or unexpected security evidence folders')
const reports=[]
for(const folder of expected){
  const path=join(root,folder),stat=await lstat(path)
  if(!stat.isDirectory()||stat.isSymbolicLink()||JSON.stringify(await readdir(path))!==JSON.stringify([file]))throw Error('Unexpected security report inventory')
  const reportPath=join(path,file),f=await lstat(reportPath)
  if(!f.isFile()||f.isSymbolicLink()||f.size<1||f.size>65536)throw Error('Invalid security report file')
  reports.push(JSON.parse(await readFile(reportPath,'utf8')))
}
const readManifest=async path=>{
  path=resolve(path)
  const stat=await lstat(path)
  if(basename(path)!=='SHA256SUMS.txt'||!stat.isFile()||stat.isSymbolicLink()||stat.size<1||stat.size>65536)throw Error('Invalid checksum inventory file')
  return readFile(path)
}
if(mode==='source')verifySourceEvidence({version,sha,reports})
else if(mode==='runtime')verifyArtifactRuntimeEvidence({version,sha,reports,manifest:parseChecksumManifest(await readManifest(checksum))})
else {
  const bytes=await readManifest(baselineChecksum),baselineManifest=parseChecksumManifest(bytes)
  const temp=await mkdtemp(join(tmpdir(),'ip-as4-attestation-'))
  try{
    const snapshot=join(temp,'SHA256SUMS.txt')
    await writeFile(snapshot,bytes,{flag:'wx'})
    verifyAttestation(snapshot,{tag:baselineTag,sha:baselineSha})
    if(!(await readFile(snapshot)).equals(bytes))throw Error('Baseline manifest snapshot changed')
    const args={version,sha,reports,manifest:parseChecksumManifest(await readManifest(checksum)),baseline:{version:baselineTag.slice(1),sha:baselineSha,manifest:baselineManifest}}
    if(mode==='catalog')verifyCatalogTransitionEvidence(args);else verifyArtifactEvidence(args)
  }finally{await rm(temp,{recursive:true,force:true})}
}
console.log(mode+' security evidence accepted for '+sha+' ('+reports.length+' reports)')
