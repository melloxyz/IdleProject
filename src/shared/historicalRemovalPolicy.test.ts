import { expect, test } from 'vitest'
import { validateRemovalMarker } from './historicalRemovalPolicy'

const accountId = '12345678-1234-4234-9234-123456789abc'
const nonce = 'a'.repeat(32)
const marker = { nonce, accountId, version: '0.4.35', origin: 'http://127.0.0.1:4040/' }
const journal = { format: 1, entries: [[accountId, 'cleared']] }

test('requires the exact disposable origin, nonce, version and retired identity', () => {
  const valid = (data: unknown, history: unknown = journal, port = '4040') =>
    validateRemovalMarker(data, marker.version, nonce, port, history)
  expect(valid(marker)).toBe(true)
  for (const patch of [{ nonce: 'b'.repeat(32) }, { version: '0.4.34' }, { origin: 'https://example.org/' },
    { origin: marker.origin + '?redirect' }, { accountId: '../other' }, { path: '/tmp' }]) {
    expect(valid({ ...marker, ...patch })).toBe(false)
  }
  for (const entries of [[], [[accountId, 'pending']], [[accountId, 'clear-pending']], [['other', 'cleared']],
    [...journal.entries, ...journal.entries]]) expect(valid(marker, { format: 1, entries })).toBe(false)
  for (const port of ['80', '65536', '04040', '4040/other']) {
    expect(valid({ ...marker, origin: 'http://127.0.0.1:' + port + '/' }, journal, port)).toBe(false)
  }
  expect(valid(marker, journal, '4041')).toBe(false)
  expect(validateRemovalMarker(marker, marker.version, undefined, '4040', journal)).toBe(false)
})
