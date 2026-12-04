import { spawn } from 'node:child_process'
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createRequire } from 'node:module'
import { summarizeSustained } from './performance-sustained-gate.mjs'

const require = createRequire(import.meta.url)
const target = process.argv[2]
if (!target) throw Error('Expected sustained result path')
const profile = await mkdtemp(join(tmpdir(), 'idle-sustained-'))
try {
  const env = {...process.env, IDLEPROJECT_VERIFY_RESULT:'1', IDLEPROJECT_VERIFY_PROFILE:profile,
    IDLEPROJECT_VERIFY_PERFORMANCE:'1', IDLEPROJECT_VERIFY_SUSTAINED:'1'}
  delete env.PORTABLE_EXECUTABLE_DIR
  delete env.ELECTRON_RUN_AS_NODE
  const child = spawn(require('electron'), [resolve('.'), '--verify-isolation'], {env, stdio:'inherit'})
  const timeout = setTimeout(() => child.kill(), 420000)
  try {
    const code = await new Promise((ok,fail) => {child.once('error',fail);child.once('exit',ok)})
    if (code !== 0) throw Error('Sustained benchmark exit ' + code)
    const raw = await readFile(join(profile,'performance-result.json'),'utf8')
    summarizeSustained(JSON.parse(raw))
    await writeFile(target,raw)
  } finally {clearTimeout(timeout)}
} finally {await rm(profile,{recursive:true,force:true,maxRetries:5,retryDelay:500})}
