import { afterEach, describe, expect, it, vi } from 'vitest'
import { createHash } from 'node:crypto'
import { mkdtemp, mkdir, readFile, writeFile, rm, readdir, realpath } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
// @ts-expect-error Release scripts are native ESM and are tested directly.
import { parseChecksumManifest, attestationArgs, verifyReleaseArtifact, stagePortable } from '../../scripts/release-trust.mjs'

const root = await mkdtemp(join(tmpdir(), 'idleproject-trust-test-'))
const sha = 'a'.repeat(40)
const name = 'IdleProject-0.2.0-portable-x64.exe'
const bytes = Buffer.from('synthetic fixture, never executed')
const digest = createHash('sha256').update(bytes).digest('hex')
const manifest = digest + '  ' + name + '\n'
const policy = { tag: 'v0.2.0', sha }
const proof = vi.fn(async () => undefined)
let count = 0
async function fixture() {
  const dir = join(root, String(++count))
  await mkdir(dir)
  const incoming = join(dir, 'incoming')
  const installed = join(dir, 'installed')
  await mkdir(incoming)
  await mkdir(installed)
  const artifact = join(incoming, name)
  const checksum = join(incoming, 'SHA256SUMS.txt')
  const previous = join(installed, 'IdleProject-0.1.0-portable-x64.exe')
  const profile = join(installed, 'IdleProject-data')
  await mkdir(profile)
  await writeFile(join(profile, 'synthetic-session.txt'), 'unchanged')
  await writeFile(previous, 'previous binary')
  await writeFile(artifact, bytes)
  await writeFile(checksum, manifest)
  return { artifact, checksum, previous, profile, installed }
}
afterEach(() => proof.mockClear())

describe('release trust', () => {
  it('parses only unambiguous checksum names', () => {
    expect(parseChecksumManifest(Buffer.from(manifest)).get(name)).toBe(digest)
    for (const bad of [manifest + manifest, digest + '  ../evil.exe\n', digest + '  ..\n', digest + '  SHA256SUMS.txt\n', digest + '  sub/file.exe\n', 'bad', '']) {
      expect(() => parseChecksumManifest(Buffer.from(bad))).toThrow()
    }
  })
  it('pins repo, release workflow, source tag/commit and hosted runner', () => {
    const args = attestationArgs('fixture.txt', policy)
    expect(args).toEqual(['attestation', 'verify', 'fixture.txt', '--repo', 'melloxyz/IdleProject', '--signer-workflow', 'melloxyz/IdleProject/.github/workflows/release.yml', '--source-ref', 'refs/tags/v0.2.0', '--source-digest', sha, '--signer-digest', sha, '--deny-self-hosted-runners', '--predicate-type', 'https://slsa.dev/provenance/v1'])
    expect(() => attestationArgs('fixture.txt', { ...policy, tag: 'main' })).toThrow()
    expect(() => attestationArgs('fixture.txt', { ...policy, sha: 'bad' })).toThrow()
  })
  it('verifies the exact manifest snapshot before trusting bytes', async () => {
    const f = await fixture()
    const attest = vi.fn(async (path: string) => {
      expect((await readFile(path)).toString()).toBe(manifest)
    })
    const result = await verifyReleaseArtifact({ ...f, ...policy, attest })
    expect(result.sha256).toBe(digest)
    expect(attest).toHaveBeenCalledOnce()
  })
  it('fails closed if attestation is unavailable or the executable is corrupted', async () => {
    const f = await fixture()
    await expect(verifyReleaseArtifact({ ...f, ...policy, attest: async () => { throw new Error('no attestation') } })).rejects.toThrow('no attestation')
    await writeFile(f.artifact, 'corrupted')
    await expect(verifyReleaseArtifact({ ...f, ...policy, attest: proof })).rejects.toThrow('digest mismatch')
  })
  it('rejects wrong release version and a manifest that omits the file', async () => {
    const f = await fixture()
    await expect(verifyReleaseArtifact({ ...f, ...policy, tag: 'v0.3.0', attest: proof })).rejects.toThrow()
    await writeFile(f.checksum, digest + '  other.exe\n')
    await expect(verifyReleaseArtifact({ ...f, ...policy, attest: proof })).rejects.toThrow()
  })
  it('stages a newer portable side by side, leaving executable and profile unchanged', async () => {
    const f = await fixture()
    const result = await stagePortable({ ...f, ...policy, attest: proof })
    expect(result.destination).toBe(join(await realpath(f.installed), name))
    expect((await readFile(result.destination)).equals(bytes)).toBe(true)
    expect(await readFile(f.previous, 'utf8')).toBe('previous binary')
    expect(await readFile(join(f.profile, 'synthetic-session.txt'), 'utf8')).toBe('unchanged')
    expect((await readdir(f.installed)).sort()).toEqual(['IdleProject-0.1.0-portable-x64.exe', name, 'IdleProject-data'].sort())
  })
  it('permits a verified newer normal release after a preview without changing the profile', async () => {
    const f = await fixture()
    const previous = join(f.installed, 'IdleProject-0.2.0-beta.1-portable-x64.exe')
    await writeFile(previous, 'preview binary')
    const result = await stagePortable({ ...f, previous, ...policy, attest: proof })
    expect(result.version).toBe('0.2.0')
    expect(await readFile(previous, 'utf8')).toBe('preview binary')
    expect(await readFile(join(f.profile, 'synthetic-session.txt'), 'utf8')).toBe('unchanged')
  })
  it('allows the historical v0.1.1 to stage its bridge but does not opt normal users into previews', async () => {
    const f = await fixture()
    const version = '0.1.2-beta.1'
    const artifactName = 'IdleProject-' + version + '-portable-x64.exe'
    const artifact = join(f.installed, '..', 'incoming', artifactName)
    const old = join(f.installed, 'IdleProject-0.1.1-portable-x64.exe')
    await writeFile(artifact, bytes)
    await writeFile(f.checksum, digest + '  ' + artifactName + '\n')
    await writeFile(old, 'historical binary')
    const options = { ...f, artifact, tag: 'v' + version, sha, attest: proof }
    await expect(stagePortable(options)).rejects.toThrow('compatible release channel')
    expect((await stagePortable({ ...options, previous: old })).version).toBe(version)
  })
  it('rejects staging inside the actual profile and a changed manifest snapshot', async () => {
    const f = await fixture()
    const misplaced = join(f.profile, 'IdleProject-0.1.0-portable-x64.exe')
    await writeFile(misplaced, 'misplaced')
    await expect(stagePortable({ ...f, previous: misplaced, ...policy, attest: proof })).rejects.toThrow('profile directory')
    await expect(stagePortable({ ...f, ...policy, attest: async (path: string) => { await writeFile(path, 'tampered') } })).rejects.toThrow('snapshot changed')
    expect((await readdir(f.installed)).includes(name)).toBe(false)
    expect(await readFile(join(f.profile, 'synthetic-session.txt'), 'utf8')).toBe('unchanged')
  })
  it('never overwrites existing destination or stages invalid/downgrade artifacts', async () => {
    const f = await fixture()
    const dest = join(f.installed, name)
    await writeFile(dest, 'existing')
    await expect(stagePortable({ ...f, ...policy, attest: proof })).rejects.toThrow()
    expect(await readFile(dest, 'utf8')).toBe('existing')
    await rm(dest)
    const newer = join(f.installed, 'IdleProject-0.3.0-portable-x64.exe')
    await writeFile(newer, 'newer')
    await expect(stagePortable({ ...f, previous: newer, ...policy, attest: proof })).rejects.toThrow()
    await expect(stagePortable({ ...f, ...policy, attest: async () => { throw new Error('unsigned') } })).rejects.toThrow()
    expect((await readdir(f.installed)).includes(name)).toBe(false)
    expect(await readFile(join(f.profile, 'synthetic-session.txt'), 'utf8')).toBe('unchanged')
  })
})

import { afterAll } from 'vitest'
afterAll(async () => { await rm(root, { recursive: true, force: true }) })
