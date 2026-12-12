import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { constants, createReadStream } from 'node:fs'
import { copyFile, link, lstat, mkdtemp, open, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { compareVersions, releaseChannel } from './release-policy.mjs'

const repository = 'melloxyz/IdleProject'
const maxManifest = 64 * 1024
const safeName = /^[A-Za-z0-9][A-Za-z0-9._-]{0,199}$/

function requireTag(tag) {
  if (typeof tag !== 'string' || !tag.startsWith('v') || tag.length > 97) throw new Error('Expected exact version tag')
  releaseChannel(tag.slice(1))
  return tag.slice(1)
}

export function parseChecksumManifest(bytes) {
  if (!Buffer.isBuffer(bytes) || !bytes.length || bytes.length > maxManifest) throw new Error('Invalid checksum manifest size')
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  const lines = text.replace(/\r\n/g, '\n').replace(/\n$/, '').split('\n')
  const result = new Map()
  for (const line of lines) {
    const match = /^([a-f0-9]{64}) {2}([A-Za-z0-9][A-Za-z0-9._-]{0,199})$/.exec(line)
    if (!match || match[0] !== line || match[2].endsWith('.') || match[2].toLowerCase() === 'sha256sums.txt' || [...result.keys()].some(name => name.toLowerCase() === match[2].toLowerCase())) throw new Error('Malformed checksum manifest')
    result.set(match[2], match[1])
  }
  return result
}

export function attestationArgs(path, { tag, sha }) {
  requireTag(tag)
  if (typeof sha !== 'string' || !/^[a-f0-9]{40}$/.test(sha) || sha.length !== 40) throw new Error('Expected exact source commit SHA')
  return ['attestation', 'verify', path, '--repo', repository,
    '--signer-workflow', repository + '/.github/workflows/release.yml',
    '--source-ref', 'refs/tags/' + tag, '--source-digest', sha, '--signer-digest', sha,
    '--deny-self-hosted-runners', '--predicate-type', 'https://slsa.dev/provenance/v1']
}

export function verifyAttestation(path, policy) {
  execFileSync('gh', attestationArgs(path, policy), {
    stdio: ['ignore', 'inherit', 'inherit'], timeout: 120_000, windowsHide: true
  })
}

async function regularFile(path, max = Number.MAX_SAFE_INTEGER) {
  const stat = await lstat(path)
  if (!stat.isFile() || stat.isSymbolicLink() || stat.size < 1 || stat.size > max) throw new Error('Expected a nonempty regular file')
  return stat
}

async function fileDigest(path) {
  await regularFile(path)
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(path)) hash.update(chunk)
  return hash.digest('hex')
}

function artifactNames(version) {
  const prefix = 'IdleProject-' + version
  return [prefix + '-setup-x64.exe', prefix + '-portable-x64.exe', prefix + '-mac-x64.dmg',
    prefix + '-mac-arm64.dmg', prefix + '-linux-x86_64.AppImage']
}

export async function verifyReleaseArtifact({ artifact, checksum, tag, sha, attest = verifyAttestation }) {
  const version = requireTag(tag)
  const name = basename(artifact)
  if (!safeName.test(name) || !artifactNames(version).includes(name)) throw new Error('Artifact does not match exact release version and platform')
  if (basename(checksum) !== 'SHA256SUMS.txt') throw new Error('Expected SHA256SUMS.txt')
  await regularFile(checksum, maxManifest)
  const bytes = await readFile(checksum)
  const manifest = parseChecksumManifest(bytes)
  const expected = manifest.get(name)
  if (!expected) throw new Error('Artifact missing from checksum manifest')
  const temp = await mkdtemp(join(tmpdir(), 'idleproject-attestation-'))
  try {
    const snapshot = join(temp, 'SHA256SUMS.txt')
    await writeFile(snapshot, bytes, { flag: 'wx' })
    // Verify exactly the immutable-in-this-operation snapshot we parsed, not a reread of the download.
    await attest(snapshot, { tag, sha })
    if (!(await readFile(snapshot)).equals(bytes)) throw new Error('Checksum snapshot changed')
    const actual = await fileDigest(artifact)
    if (actual !== expected) throw new Error('Artifact digest mismatch')
    return { version, name, sha256: actual }
  } finally { await rm(temp, { recursive: true, force: true }) }
}

// Publish complete, verified bytes without overwriting a concurrent/existing destination.
// On Windows removable volumes without hard links, File.Move's non-overwriting
// same-volume operation is the fallback. Never fall back to a final-path copy.
export async function publishPortableFile(staged,destination,hardLink=link){
  try{await hardLink(staged,destination)}
  catch(error){
    if(process.platform!=='win32'||!['EPERM','ENOSYS','ENOTSUP','EOPNOTSUPP','EXDEV','EINVAL'].includes(error?.code))throw error
    const powershell=join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe')
    execFileSync(powershell,['-NoLogo','-NoProfile','-NonInteractive','-Command','$ErrorActionPreference = "Stop"; [System.IO.File]::Move($env:IDLEPROJECT_STAGE_SOURCE, $env:IDLEPROJECT_STAGE_DESTINATION)'],{
      env:{...process.env,IDLEPROJECT_STAGE_SOURCE:staged,IDLEPROJECT_STAGE_DESTINATION:destination},
      stdio:['ignore','ignore','ignore'],timeout:30000,windowsHide:true
    })
  }
}

// The incomplete copy never has the final executable name. An interrupted
// process can leave only its private staging directory, not a partial .exe.
export async function stageVerifiedPortableFile(artifact,destination,expectedDigest,{copy=copyFile,publish=publishPortableFile}={}){
  if(typeof expectedDigest!=='string'||expectedDigest.length!==64||!/^[a-f0-9]{64}$/.test(expectedDigest))throw Error('Invalid expected artifact digest')
  const staging=await mkdtemp(join(dirname(destination),'.idleproject-stage-'))
  try{
    const partial=join(staging,'download.partial')
    await copy(artifact,partial,constants.COPYFILE_EXCL)
    await regularFile(partial)
    const handle=await open(partial,'r+')
    try{await handle.sync()}finally{await handle.close()}
    if(await fileDigest(partial)!==expectedDigest)throw Error('Staged executable digest mismatch')
    const stagedIdentity=await lstat(partial)
    await publish(partial,destination)
    try{
      if(await fileDigest(destination)!==expectedDigest)throw Error('Published staged executable digest mismatch')
    }catch(error){
      // Only remove the file we actually published, never an unrelated replacement.
      const actual=await lstat(destination).catch(e=>{if(e.code==='ENOENT')return null;throw e})
      if(actual?.isFile()&&!actual.isSymbolicLink()&&actual.dev===stagedIdentity.dev&&actual.ino===stagedIdentity.ino)await rm(destination,{force:true})
      throw error
    }
  }finally{await rm(staging,{recursive:true,force:true})}
}

export async function stagePortable(options) {
  const { artifact, previous, tag } = options
  const version = requireTag(tag)
  const oldName = basename(previous)
  const match = /^IdleProject-(.+)-portable-x64\.exe$/.exec(oldName)
  if (!match || match[0] !== oldName || basename(artifact) !== 'IdleProject-' + version + '-portable-x64.exe') throw new Error('Expected versioned x64 Portable executables')
  const oldVersion = match[1]
  if (compareVersions(version, oldVersion) <= 0 || (releaseChannel(version) === 'prerelease' && releaseChannel(oldVersion) === 'stable' && oldVersion !== '0.1.1')) throw new Error('Portable staging requires a newer compatible release channel')
  await regularFile(previous)
  const directory = await realpath(dirname(resolve(previous)))
  if (directory.split(/[\\\\/]/).some(part => part.toLowerCase() === 'idleproject-data')) throw new Error('Cannot stage inside the account profile directory')
  const destination = join(directory, basename(artifact))
  const verified = await verifyReleaseArtifact(options)
  await stageVerifiedPortableFile(artifact,destination,verified.sha256)
  return { ...verified, destination }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const [mode, artifact, checksum, tag, sha, previous, ...extra] = process.argv.slice(2)
  if (!artifact || !checksum || !tag || !sha || extra.length || (mode === 'verify' && previous) || (mode === 'stage-portable' && !previous)) throw new Error('Usage: node scripts/release-trust.mjs verify <artifact> <SHA256SUMS.txt> <tag> <commit> | stage-portable <artifact> <SHA256SUMS.txt> <tag> <commit> <previous.exe>')
  if (mode === 'verify') {
    const result = await verifyReleaseArtifact({ artifact, checksum, tag, sha })
    console.log('Verified release artifact: ' + result.name + ' (sha256 ' + result.sha256 + ')')
  } else if (mode === 'stage-portable') {
    const result = await stagePortable({ artifact, checksum, tag, sha, previous })
    console.log('Staged verified portable executable: ' + result.destination)
    console.log('Previous executable and IdleProject-data were not modified. Close the app and back up the profile before launching the new version.')
  } else throw new Error('Unknown release trust command')
}
