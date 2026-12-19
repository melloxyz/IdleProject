import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdtemp, mkdir, rm, writeFile, realpath } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

const { getVersion } = vi.hoisted(() => ({ getVersion: vi.fn(() => '0.1.1-r6.1') }))
vi.mock('electron', () => ({ app: { getVersion }, BrowserWindow: class {}, session: {}, safeStorage: {} }))
import { guardUpgradeProfile } from '../main/upgradeVerify'

const nonce = 'a'.repeat(32)
const root = await mkdtemp(join(await realpath(tmpdir()), 'idleproject-upgrade-'))
const profile = join(root, 'profile')
const marker = join(root, 'upgrade-fixture.json')
const data = { nonce, first: '0.1.1-r6.1', second: '0.1.1-r6.2', portable: false }
await mkdir(profile)
beforeEach(async () => {
  getVersion.mockReturnValue(data.first)
  vi.stubEnv('IDLEPROJECT_UPGRADE_NONCE', nonce)
  await writeFile(marker, JSON.stringify(data))
})
afterEach(() => vi.unstubAllEnvs())
afterAll(async () => rm(root, { recursive: true, force: true }))

describe('upgrade fixture guard', () => {
  it('requires the exact synthetic version, phase and nonce', () => {
    expect(guardUpgradeProfile(profile, false, 'seed')).toEqual(data)
    expect(() => guardUpgradeProfile(profile, false, 'check')).toThrow('version or identity')
    expect(() => guardUpgradeProfile(profile, false, 'reopen')).toThrow('version or identity')
    getVersion.mockReturnValue(data.second)
    expect(guardUpgradeProfile(profile, false, 'check')).toEqual(data)
    expect(guardUpgradeProfile(profile, false, 'reopen')).toEqual(data)
    expect(() => guardUpgradeProfile(profile, false, 'rollback')).toThrow()
  })
  it('accepts the same canonical Windows temporary directory with a different case', () => {
    if (process.platform !== 'win32') return
    const alternate = root.toUpperCase()
    expect(guardUpgradeProfile(join(alternate, 'profile'), false, 'seed')).toEqual(data)
  })
  it('rejects non-fixture paths and distribution mismatches', () => {
    expect(() => guardUpgradeProfile(root, false, 'seed')).toThrow()
    expect(() => guardUpgradeProfile(profile, true, 'seed')).toThrow()
    expect(() => guardUpgradeProfile(undefined, false, 'seed')).toThrow()
  })
  it('rejects absent or mismatched marker identity', async () => {
    vi.stubEnv('IDLEPROJECT_UPGRADE_NONCE', 'b'.repeat(32))
    expect(() => guardUpgradeProfile(profile, false, 'seed')).toThrow()
    vi.stubEnv('IDLEPROJECT_UPGRADE_NONCE', nonce)
    await rm(marker)
    expect(() => guardUpgradeProfile(profile, false, 'seed')).toThrow()
  })
})
