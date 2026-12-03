import { randomUUID } from 'node:crypto'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { strict as assert } from 'node:assert'
import { ExtensionRegistry } from './registry'
import { CapabilityBroker } from './capabilityBroker'
import { AccountGenerations } from './accountGenerations'

/** Main-process synthetic adapter, never accesses a real game or browser. */
export async function verifyCapabilityBroker(version: string): Promise<void> {
  const root = await mkdtemp(join(tmpdir(), 'idleproject-ee4-verify-'))
  const file = join(root, 'synthetic.idleext')
  const account = randomUUID(), other = randomUUID()
  const origin = 'https://extension.example.invalid', id = 'example.reader'
  const manifest = {
    schemaVersion: 1, id, version: '1.0.0', engine: '>=0.4.0 <1.0.0',
    name: { en: 'Synthetic' }, description: { en: 'Verification only' },
    scope: { kind: 'game', origins: [origin] }, permissions: ['game.state.read'], files: []
  }
  try {
    await writeFile(file, JSON.stringify({ format: 1, entries: [{ path: 'manifest.json', base64: Buffer.from(JSON.stringify(manifest)).toString('base64') }] }))
    const registry = await ExtensionRegistry.open(root, version, a => a === account || a === other ? origin : undefined)
    const review = await registry.review(file)
    await registry.install(file, { digest: review.digest, previousDigest: null })
    const broker = new CapabilityBroker((ext, a) => registry.authority(ext, a),
      a => generations.resolve(a), async () => ({ level: 42, name: 'Synthetic', token: 'never-return' }))
    const generations = new AccountGenerations(a => broker.revokeAccount(a))
    generations.activate(account, origin)
    generations.activate(other, origin)
    assert.throws(() => broker.open(id, account, review.digest))
    await registry.enable(id, account, origin, ['game.state.read'], review.digest)
    const first = broker.open(id, account, review.digest)
    assert.deepEqual(await broker.read(first), { level: 42, name: 'Synthetic' })
    assert.throws(() => broker.open(id, other, review.digest))
    generations.activate(account, origin)
    await assert.rejects(broker.read(first))
    const second = broker.open(id, account, review.digest)
    const disable = registry.disable(id, account)
    assert.equal(registry.authority(id, account), null)
    await assert.rejects(broker.read(second))
    await disable
    assert.throws(() => broker.open(id, account, review.digest))
    await registry.enable(id, account, origin, ['game.state.read'], review.digest)
    const third = broker.open(id, account, review.digest)
    await assert.rejects(broker.read(second))
    generations.invalidateAll()
    await assert.rejects(broker.read(third))
    broker.revokeAll()
    console.log('Verified EE4 main-only capability broker: explicit account consent, bounded projection, generation rotation, synchronous registry invalidation and stale lease rejection')
  } finally { await rm(root, { recursive: true, force: true }) }
}
