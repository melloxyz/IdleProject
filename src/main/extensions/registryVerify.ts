import { randomUUID } from 'node:crypto'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { strict as assert } from 'node:assert'
import { ExtensionRegistry } from './registry'

/** Synthetic fixture only, in its own temporary directory, never a real profile. */
export async function verifyExtensionRegistry(version: string): Promise<void> {
  const root = await mkdtemp(join(tmpdir(), 'idleproject-ee2-verify-'))
  const file = join(root, 'synthetic.idleext')
  const first = randomUUID(), second = randomUUID()
  const origin = 'https://extension.example.invalid'
  const accounts = new Map<string, string>([[first, origin], [second, origin]])
  const open = () => ExtensionRegistry.open(root, version, id => accounts.get(id))
  const manifest = (release: string, permissions: string[]) => {
    const value = {
      schemaVersion: 1, id: 'example.synthetic', version: release,
      engine: '>=0.4.0 <1.0.0', name: { en: 'Synthetic' }, description: { en: 'Verification only' },
      scope: { kind: 'game', origins: [origin] }, permissions, files: []
    }
    return JSON.stringify({ format: 1, entries: [{ path: 'manifest.json', base64: Buffer.from(JSON.stringify(value)).toString('base64') }] })
  }
  try {
    await writeFile(file, manifest('1.0.0', ['panel.render']))
    let registry = await open()
    const review = await registry.review(file)
    await registry.install(file, { digest: review.digest, previousDigest: review.previousDigest })
    assert.equal(registry.consent(review.manifest.id, first), null)
    await registry.enable(review.manifest.id, first, origin, ['panel.render'], review.digest)
    registry = await open()
    assert.deepEqual(registry.consent(review.manifest.id, first)?.permissions, ['panel.render'])
    assert.equal(registry.consent(review.manifest.id, second), null)
    accounts.set(first, 'https://foreign.example.invalid')
    assert.equal(registry.consent(review.manifest.id, first), null)
    await registry.revokeAccount(first)
    await writeFile(file, manifest('1.1.0', ['panel.render', 'game.state.read']))
    const update = await registry.review(file)
    assert.deepEqual(update.addedPermissions, ['game.state.read'])
    await registry.install(file, { digest: update.digest, previousDigest: update.previousDigest })
    registry = await open()
    assert.equal(registry.list()[0].manifest.version, '1.1.0')
    assert.deepEqual(registry.list()[0].consents, [])
    await registry.uninstall(update.manifest.id, update.digest)
    assert.deepEqual((await open()).list(), [])
    console.log('Verified real Electron native extension registry: review, install, independent consent, reopen, revoke, update and uninstall')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
}
