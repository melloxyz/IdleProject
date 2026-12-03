import { describe, expect, it } from 'vitest'
// @ts-expect-error The release scripts are standalone Node ESM.
import { requiresVersionBump, releaseDecision } from '../../scripts/release-activation.mjs'

describe('release activation policy', () => {
  it('requires a higher version for changes distributed to users', () => {
    for (const path of ['src/main/index.ts', 'src/renderer/src/App.tsx', 'assets/icon.png', 'resources/icon.ico', 'pnpm-lock.yaml', 'electron-builder.yml']) {
      expect(requiresVersionBump([path])).toBe(true)
    }
    expect(requiresVersionBump(['src/shared/updateStatus.test.ts', 'docs/README.md', 'catalog/games.json', '.github/workflows/ci.yml'])).toBe(false)
  })
  it('only activates an explicit higher version after exact successful checks', () => {
    const input = { previous: '0.1.0', version: '0.1.1', sha: 'a'.repeat(40), tags: [], checksReady: true }
    expect(releaseDecision(input)).toEqual({ action: 'tag', tag: 'v0.1.1' })
    expect(releaseDecision({ ...input, version: '0.1.0' })).toEqual({ action: 'skip' })
    expect(releaseDecision({ ...input, checksReady: false })).toEqual({ action: 'skip' })
    expect(() => releaseDecision({ ...input, version: '0.0.9' })).toThrow()
  })
  it('never retargets tags or publishes older versions, but allows recovery of same-commit tag', () => {
    const sha = 'a'.repeat(40)
    const input = { previous: '0.1.0', version: '0.1.1', sha, tags: [], checksReady: true }
    expect(releaseDecision({ ...input, tags: [{ tag: 'v0.1.1', sha }] })).toEqual({ action: 'existing', tag: 'v0.1.1' })
    expect(() => releaseDecision({ ...input, tags: [{ tag: 'v0.1.1', sha: 'b'.repeat(40) }] })).toThrow()
    expect(() => releaseDecision({ ...input, tags: [{ tag: 'v0.2.0', sha }] })).toThrow()
  })
})
