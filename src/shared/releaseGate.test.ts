import { describe, expect, it } from 'vitest'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const modulePath = pathToFileURL(resolve('scripts/release-gate.mjs')).href
const sha = 'a'.repeat(40)
const success = { head_sha: sha, head_branch: 'main', event: 'push', status: 'completed', conclusion: 'success' }
const files = [{ name: 'app.exe', size: 100, digest: 'sha256:' + 'a'.repeat(64) }, { name: 'SHA256SUMS.txt', size: 80, digest: 'sha256:' + 'b'.repeat(64) }]
const uploaded = files.map(file => ({ ...file, state: 'uploaded' }))
const draft = { id: 5, tag_name: 'v0.1.0', draft: true, prerelease: true }

describe('release publication gate', () => {
  it('creates a draft against the verified existing tag without sending target_commitish', async () => {
    const { draftCreationFields } = await import(modulePath)
    for (const prerelease of [false, true]) {
      const tag = prerelease ? 'v0.4.18-beta.1' : 'v0.4.18'
      const fields = draftCreationFields(tag, prerelease)
      expect(fields).toEqual(['-f', 'tag_name=' + tag, '-f', 'name=' + tag, '-F', 'body=@release-assets/release-notes.txt', '-F', 'draft=true', '-F', 'prerelease=' + prerelease, '-f', 'make_latest=false'])
      expect(fields.some((field: string) => field.startsWith('target_commitish='))).toBe(false)
    }
  })
  it('waits for an exact newly created draft to become visible without creating another', async () => {
    const { confirmCreatedDraft } = await import(modulePath)
    let reads = 0
    let waits = 0
    const result = confirmCreatedDraft(draft, 'v0.1.0', true, () => ++reads < 3 ? null : draft, () => { waits++ })
    expect(result).toEqual(draft)
    expect(reads).toBe(3)
    expect(waits).toBe(2)
  })
  it('fails closed on a changed draft or exhausted visibility checks', async () => {
    const { confirmCreatedDraft } = await import(modulePath)
    for (const value of [{ ...draft, id: 6 }, { ...draft, draft: false }, { ...draft, prerelease: false }]) {
      expect(() => confirmCreatedDraft(draft, 'v0.1.0', true, () => value, () => undefined)).toThrow()
    }
    let reads = 0
    expect(() => confirmCreatedDraft(draft, 'v0.1.0', true, () => { reads++; return null }, () => undefined)).toThrow('Draft not visible')
    expect(reads).toBe(6)
    expect(() => confirmCreatedDraft({ ...draft, draft: false }, 'v0.1.0', true, () => draft, () => undefined)).toThrow()
  })
  it('requires exact successful main push checks', async () => {
    const { verifyRun } = await import(modulePath)
    expect(() => verifyRun('CI', sha, [success])).not.toThrow()
    for (const run of [{ ...success, head_sha: 'b'.repeat(40) }, { ...success, event: 'pull_request' }, { ...success, head_branch: 'other' }, { ...success, status: 'in_progress' }, { ...success, conclusion: 'failure' }]) {
      expect(() => verifyRun('CI', sha, [run, success])).toThrow()
    }
    expect(() => verifyRun('CI', sha, [])).toThrow()
  })
  it('uploads missing assets only and resumes a matching draft', async () => {
    const { publicationPlan } = await import(modulePath)
    expect(publicationPlan(draft, uploaded.slice(0, 1), files, 'v0.1.0', true)).toEqual({ action: 'resume', missing: ['SHA256SUMS.txt'] })
    expect(publicationPlan(null, [], files, 'v0.1.0', true)).toEqual({ action: 'create', missing: files.map(f => f.name) })
  })
  it('treats a complete published release as immutable', async () => {
    const { publicationPlan } = await import(modulePath)
    expect(publicationPlan({ ...draft, draft: false }, uploaded, files, 'v0.1.0', true)).toEqual({ action: 'noop', missing: [] })
    expect(() => publicationPlan({ ...draft, draft: false }, uploaded.slice(0, 1), files, 'v0.1.0', true)).toThrow()
  })
  it('blocks conflicting assets, unexpected assets and channel mismatches', async () => {
    const { publicationPlan } = await import(modulePath)
    for (const assets of [[{ ...uploaded[0], digest: 'sha256:wrong' }], [{ ...uploaded[0], state: 'starter' }], [{ ...uploaded[0], size: 999 }], [{ ...uploaded[0], name: 'extra.exe' }], [uploaded[0], uploaded[0]]]) {
      expect(() => publicationPlan(draft, assets, files, 'v0.1.0', true)).toThrow()
    }
    expect(() => publicationPlan({ ...draft, prerelease: false }, [], files, 'v0.1.0', true)).toThrow()
    expect(() => publicationPlan({ ...draft, tag_name: 'v0.2.0' }, [], files, 'v0.1.0', true)).toThrow()
  })
  it('recovers an interrupted draft without overwriting uploaded assets', async () => {
    const { executePublication } = await import(modulePath)
    let release: typeof draft | null = null
    const assets: typeof uploaded = []
    let fail = true
    const calls: string[] = []
    const api = {
      verifyTag: () => undefined,
      findRelease: () => release,
      listAssets: () => assets.slice(),
      createDraft: () => { calls.push('create'); release = { ...draft }; return release },
      upload: (_id: number, name: string) => {
        calls.push('upload:' + name)
        if (name === files[1].name && fail) throw new Error('simulated upload failure')
        assets.push(uploaded.find(file => file.name === name)!)
      },
      publish: () => { calls.push('publish'); release = { ...draft, draft: false }; return release }
    }
    expect(() => executePublication(api, files, 'v0.1.0', true)).toThrow('simulated upload failure')
    expect(calls).not.toContain('publish')
    fail = false
    expect(executePublication(api, files, 'v0.1.0', true)).toContain('published')
    expect(executePublication(api, files, 'v0.1.0', true)).toContain('Already published')
    expect(calls).toEqual(['create', 'upload:app.exe', 'upload:SHA256SUMS.txt', 'upload:SHA256SUMS.txt', 'publish'])
  })
  it('blocks a moved tag or an upload whose digest is wrong before publishing', async () => {
    const { executePublication } = await import(modulePath)
    let published = false
    const assets = uploaded.slice(0, 1)
    const api = {
      verifyTag: () => undefined,
      findRelease: () => draft,
      listAssets: () => assets,
      createDraft: () => { throw new Error('unexpected create') },
      upload: () => { assets.push({ ...uploaded[1], digest: 'sha256:wrong' }) },
      publish: () => { published = true; return { ...draft, draft: false } }
    }
    expect(() => executePublication(api, files, 'v0.1.0', true)).toThrow('Conflicting release asset')
    expect(published).toBe(false)
    expect(() => executePublication({ ...api, verifyTag: () => { throw new Error('tag moved') } }, files, 'v0.1.0', true)).toThrow('tag moved')
    expect(published).toBe(false)
  })

  it('requires every named job, rejecting skipped or duplicate jobs', async () => {
    const { verifyJobs } = await import(modulePath)
    const job = { name: 'Quality / ubuntu-24.04', status: 'completed', conclusion: 'success' }
    const windows = { ...job, name: 'Quality / windows-2025' }
    const expected = [job.name, windows.name]
    expect(() => verifyJobs('CI', expected, [job, windows])).not.toThrow()
    expect(() => verifyJobs('CI', expected, [job])).toThrow()
    expect(() => verifyJobs('CI', expected, [job, { ...windows, conclusion: 'skipped' }])).toThrow()
    expect(() => verifyJobs('CI', expected, [job, job, windows])).toThrow()
  })

})
