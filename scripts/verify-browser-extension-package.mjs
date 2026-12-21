import {readFileSync,readdirSync,lstatSync,writeFileSync} from 'node:fs'
import {join,relative,sep,normalize,posix} from 'node:path'
import {fileURLToPath} from 'node:url'
import {createRequire} from 'node:module'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'

const [archive,executable,evidence]=process.argv.slice(2)
if(!archive||!executable||!evidence)throw Error('Expected ASAR, executable and fresh evidence output')
const root=fileURLToPath(new URL('../',import.meta.url))
const require=createRequire(import.meta.url)
const builderRequire=createRequire(require.resolve('electron-builder'))
const asar=createRequire(builderRequire.resolve('app-builder-lib'))('@electron/asar')
const sha=bytes=>createHash('sha256').update(bytes).digest('hex')
const extract=p=>asar.extractFile(archive,normalize(p))
const list=asar.listPackage(archive).map(p=>p.replace(/\\/g,'/').replace(/^\//,''))
const entries=new Set(list)
assert.equal(entries.size,list.length,'Duplicate archive entries')
assert.ok(list.every(p=>!/(^|\/)(AGENTS\.md|\.agents|\.claude|\.git)(\/|$)/i.test(p)),'Private archive path')
const roots=list.filter(p=>!p.includes('/')).sort()
assert.deepEqual(roots,['CHANGELOG.md','LICENSE','catalog','node_modules','out','package.json'])
const manifest=JSON.parse(extract('package.json')),source=JSON.parse(readFileSync(join(root,'package.json')))
assert.equal(manifest.version,source.version)
assert.equal(manifest.main,'./out/main/index.js')
assert.deepEqual(manifest.dependencies,source.dependencies)
const packagePaths=list.filter(p=>/^node_modules\/.+\/package\.json$/.test(p))
for(const name of Object.keys(manifest.dependencies))assert.ok(entries.has('node_modules/'+name+'/package.json'),'Missing production dependency '+name)
for(const p of packagePaths){
  const metadata=JSON.parse(extract(p))
  for(const dep of Object.keys(metadata.dependencies||{})){
    if(metadata.optionalDependencies?.[dep])continue
    let directory=posix.dirname(p),found=false
    for(;;){
      if(entries.has((directory==='.'?'':directory+'/')+'node_modules/'+dep+'/package.json')){found=true;break}
      if(directory==='.')break
      directory=posix.dirname(directory)
    }
    assert.ok(found,'Missing transitive production dependency '+dep+' for '+p)
  }
}
function walk(dir){
  return readdirSync(dir,{withFileTypes:true}).flatMap(item=>{
    const file=join(dir,item.name)
    if(item.isDirectory())return walk(file)
    assert.ok(item.isFile(),'Unexpected non-file bundle output')
    return [file]
  })
}
const outputs=walk(join(root,'out'))
assert.ok(outputs.length>0,'Missing build output')
for(const file of outputs){
  const path=relative(root,file).split(sep).join('/')
  assert.ok(entries.has(path),'Missing bundle '+path)
  assert.equal(sha(extract(path)),sha(readFileSync(file)),'Bundle mismatch '+path)
}
const main=extract('out/main/index.js').toString()
const guards={
  productionNull:main.includes('const browserExtensionConfiguration = null;'),
  productionOpen:main.includes('await openBrowserCoordinator(browserExtensionConfiguration);'),
  nullShortCircuit:main.includes('if (!config) return null;'),
  unconfiguredIPC:main.includes('if (!browserCoordinator) return { status: "unconfigured", entries: [] };'),
  packagedPortableRejection:/if \(!validMode \|\| app\.isPackaged \|\| process\.env\.IDLEPROJECT_VERIFY_RESULT !== "1" \|\| process\.env\.PORTABLE_EXECUTABLE_DIR[^\n]+Invalid development-only browser extension fixture/.test(main),
  performancePackagedRejection:main.includes('!app.isPackaged && process.argv.includes("--verify-browser-extensions-update-performance")'),
  runtimeFixtureKeyGeneration:/generateKeyPairSync\(["'](?:ed25519|rsa)["']/.test(main),
  candidateIdsAbsent:!main.includes('mhnplloljgchpfpcpbhmcokmnefodjnh')&&!main.includes('olccbpdjdkbfgondiiaicmlifhbcggmk'),
  noEmbeddedPrivateKey:! /-----BEGIN (?:RSA |EC |ENCRYPTED )?PRIVATE KEY-----/.test(main)
}
for(const [name,value] of Object.entries(guards))assert.ok(value,'Missing packaged guard: '+name)
function metadata(file){
  const stat=lstatSync(file)
  assert.ok(stat.isFile()&&!stat.isSymbolicLink()&&stat.size>0,'Invalid artifact file')
  return {bytes:stat.size,sha256:sha(readFileSync(file))}
}
const result={ok:true,platform:process.platform,arch:process.arch,version:manifest.version,entryCount:list.length,roots,
  outputFilesCompared:outputs.length,productionDependencyMetadata:packagePaths.length,guards,
  archive:metadata(archive),executable:metadata(executable)}
writeFileSync(evidence,JSON.stringify(result,null,2),{flag:'wx'})
console.log(JSON.stringify(result))
