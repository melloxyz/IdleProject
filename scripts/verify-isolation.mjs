import { spawn } from 'node:child_process'
import { mkdtemp, mkdir, copyFile, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve, basename } from 'node:path'
import { createRequire } from 'node:module'
import { createHash } from 'node:crypto'
import { verifyCatalogRestart } from './verify-catalog-restart.mjs'

const require = createRequire(import.meta.url)
const temp = await mkdtemp(join(tmpdir(), 'idleproject-isolation-'))
const artifact = process.argv[2]
const portable = process.argv.includes('--portable')
const profile = portable ? join(temp, 'IdleProject-data') : join(temp, 'profile')
try {
  let executable = artifact ? resolve(artifact) : require('electron')
  if (portable) {
    if (!artifact || process.platform !== 'win32') throw new Error('Expected a Windows portable artifact')
    const copy = join(temp, basename(executable))
    await copyFile(executable, copy)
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
  const child = spawn(executable, args, { env, stdio: 'inherit', windowsHide: true })
  // The full regression suite now includes inventory/RMT refresh and native-control
  // cooldown fixtures. Hosted Windows exceeded the old two-minute aggregate limit.
  // Keep individual assertions and runtime capability deadlines unchanged.
  const deadlineMs = 240_000
  let timedOut = false
  const timeout = setTimeout(() => { timedOut = true; child.kill() }, deadlineMs)
  try {
    const code = await new Promise((ok, reject) => {
      child.once('error', reject)
      child.once('exit', ok)
    })
    try {
    if (process.env.IDLEPROJECT_UP3_DIAG_DIR) {
      const out=resolve(process.env.IDLEPROJECT_UP3_DIAG_DIR)
      const files={}
      for (const name of ['up3-verification-diagnostic.json','up3-native-capture-diagnostic.json']) {
        try {await copyFile(join(profile,name),join(out,name));files[name]=true}
        catch (error) {files[name]=false;if(error.code!=='ENOENT')throw error}
      }
      let isolationResultPresent=false
      try {await readFile(join(profile,'isolation-result.json'),'utf8');isolationResultPresent=true}catch{/* no result file after a failed verification */}
      const diagnostic={portable,code,timedOut,isolationResultPresent,files}
      console.log('UP3_DIAG_WRAPPER '+JSON.stringify(diagnostic))
      await import('node:fs/promises').then(({writeFile})=>writeFile(join(out,'portable-wrapper-result.json'),JSON.stringify(diagnostic)))
    }
    }catch{console.error('UP3_DIAG_WRAPPER unavailable')}
    if (timedOut) throw new Error('Electron smoke exceeded aggregate deadline: ' + deadlineMs + 'ms')
    if (code !== 0) throw new Error('Electron smoke exit: ' + code)
    const result = JSON.parse(await readFile(join(profile, 'isolation-result.json'), 'utf8'))
    const expectedVersion = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8')).version
    if (!result.ok || result.portable !== portable || !result.shutdown || result.version !== expectedVersion) throw new Error('Incorrect profile, isolation, shutdown or runtime version')
    const stored = JSON.parse(await readFile(join(profile, 'workspace.store.json'), 'utf8'))
    if (stored.format !== 1 || createHash('sha256').update(Buffer.from(stored.payload, 'base64')).digest('hex') !== stored.sha256) throw new Error('Workspace not saved on graceful shutdown')
    console.log('Verified real session isolation and graceful shutdown; portable=' + result.portable)
  } finally {
    clearTimeout(timeout)
  }
} finally {
  await rm(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 })
}

await verifyCatalogRestart(artifact,portable)
