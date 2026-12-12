import { spawn } from 'node:child_process'
import { mkdtemp, mkdir, copyFile, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve, basename } from 'node:path'
import { createRequire } from 'node:module'
import { createHash } from 'node:crypto'
import { verifyCatalogRestart } from './verify-catalog-restart.mjs'
import {captureVerification,verifyPrivacyOutput,verifyPrivacyFixtureReport,privacyFailureReason,readPortableVerificationOutput} from './privacy-output.mjs'
import {privacyContractReport} from './privacy-contract-report.mjs'
import {verifyPrivacyRestart} from './verify-privacy-restart.mjs'

const require = createRequire(import.meta.url)
const temp = await mkdtemp(join(tmpdir(), 'ip-iso-'))
const artifact = process.argv[2]
const portable = process.argv.includes('--portable')
const profile = portable ? join(temp, 'IdleProject-data') : join(temp, 'profile')
const started=Date.now()
let evidence
try {
  let executable = artifact ? resolve(artifact) : require('electron')
  if (portable) {
    if (!artifact || process.platform !== 'win32') throw new Error('Expected a Windows portable artifact')
    const copy = join(temp, basename(executable))
    await copyFile(executable, copy)
    await mkdir(profile)
    executable = copy
  } else {
    await mkdir(profile, { recursive: true })
  }
  const args = [...(artifact ? [] : [resolve('.')]), '--verify-isolation']
  const env = { ...process.env, IDLEPROJECT_VERIFY_RESULT: '1' }
  delete env.ELECTRON_RUN_AS_NODE
  delete env.PORTABLE_EXECUTABLE_DIR
  delete env.IDLEPROJECT_VERIFY_PROFILE
  if (!portable) env.IDLEPROJECT_VERIFY_PROFILE = profile
  const child = spawn(executable, args, { env, stdio: ['ignore','pipe','pipe'], windowsHide: true })
  // The full regression suite now includes inventory/RMT refresh and native-control
  // cooldown fixtures. Hosted Windows exceeded the old two-minute aggregate limit.
  // Keep individual assertions and runtime capability deadlines unchanged.
  const captured=captureVerification(child)
  const deadlineMs = 240_000
  let timedOut = false
  const timeout = setTimeout(() => { timedOut = true; child.kill() }, deadlineMs)
  try {
    const code = await new Promise((ok, reject) => {
      child.once('error', reject)
      child.once('close', ok)
    })
    const launcherStreams=captured()
    if (timedOut) throw new Error('Electron smoke exceeded aggregate deadline: ' + deadlineMs + 'ms')
    if (code !== 0) {
      const appStreams=portable?await readPortableVerificationOutput(temp).catch(()=>[]):[]
      throw new Error('Electron smoke exit: ' + code + '; ' + privacyFailureReason([...launcherStreams,...appStreams]))
    }
    const appStreams=portable?await readPortableVerificationOutput(temp):['','']
    const streams=launcherStreams.map((value,i)=>value+'\n'+appStreams[i])
    await verifyPrivacyOutput(temp,streams)
    // The real native Mod fixture writes only a random synthetic marker to the
    // disposable verification root. Scan before printing any process output.
    const modMarker=JSON.parse(await readFile(join(temp,'as3-mod-output-marker.json'),'utf8'))
    if(typeof modMarker!=='string'||!/^as3-mod-only-[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(modMarker))throw Error('Missing AS3 synthetic Mod output control')
    const modForms=[modMarker,encodeURIComponent(modMarker),Buffer.from(modMarker).toString('base64'),Buffer.from(modMarker).toString('base64url')]
    if(streams.some(value=>modForms.some(marker=>value.includes(marker))))throw Error('Synthetic Mod-private marker in process output')
    console.log('AS3 Mod-only stdout/stderr synthetic marker scan PASS')
    const result = JSON.parse(await readFile(join(profile, 'isolation-result.json'), 'utf8'))
    const expectedVersion = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8')).version
    verifyPrivacyFixtureReport(streams,{platform:process.platform,arch:process.arch,version:expectedVersion})
    process.stdout.write(streams[0]);process.stderr.write(streams[1])
    if (!result.ok || result.portable !== portable || !result.shutdown || result.version !== expectedVersion) throw new Error('Incorrect profile, isolation, shutdown or runtime version')
    const stored = JSON.parse(await readFile(join(profile, 'workspace.store.json'), 'utf8'))
    if (stored.format !== 1 || createHash('sha256').update(Buffer.from(stored.payload, 'base64')).digest('hex') !== stored.sha256) throw new Error('Workspace not saved on graceful shutdown')
    const lines=streams[0].split(/\r?\n/)
    const providerLines=lines.filter(l=>l.startsWith('Workspace provider evidence '))
    const provider=providerLines.length===1?JSON.parse(providerLines[0].slice('Workspace provider evidence '.length)):null
    const fixture=JSON.parse(lines.find(l=>l.includes('account-privacy-fixture')))
    evidence={fixtureVerified:true,outputScanVerified:true,shutdownVerified:true,persistenceVerified:lines.includes('Verified real persistence: current provider, atomic saves and reload, backup recovery'),importVerified:lines.includes('Verified UI E2E: version, invalid URL, create game/account, start, layout, theme, export, invalid/valid import, settings close'),provider,platform:process.platform,arch:process.arch,version:expectedVersion,electronVersion:fixture.electronVersion,packaged:!!artifact}
    console.log('Verified real session isolation and graceful shutdown; portable=' + result.portable)
  } finally {
    clearTimeout(timeout)
  }
} finally {
  await rm(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 })
}

await verifyCatalogRestart(artifact,portable)
const privacyRestartEvidence=await verifyPrivacyRestart(artifact,portable)
const report=privacyContractReport({...evidence,portable,catalogRestartVerified:true,privacyRestartVerified:!artifact&&privacyRestartEvidence.ok,privacyRestartEvidence,durationMs:Date.now()-started})
console.log(JSON.stringify(report))
if(!report.ok)throw Error('Privacy contract evidence incomplete')
