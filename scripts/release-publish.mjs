import { execFileSync } from 'node:child_process'
import { readFileSync, readdirSync, statSync, createReadStream } from 'node:fs'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { releaseChannel } from './release-policy.mjs'
import { parseChecksumManifest, verifyAttestation } from './release-trust.mjs'
import { confirmCreatedDraft, draftCreationFields, executePublication, verifyRun, verifyJobs, requiredMainChecks } from './release-gate.mjs'

const [mode, repo, sha, tag] = process.argv.slice(2)
if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo ?? '') || !/^[a-f0-9]{40}$/.test(sha ?? '')) throw new Error('Expected repository and exact commit SHA')
const gh = (...args) => execFileSync('gh', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'], maxBuffer: 16 * 1024 * 1024, timeout: 180_000 }).trim()
const api = (...args) => JSON.parse(gh('api', ...args))
const pages = path => api('--paginate', '--slurp', path).flat()
function verifyChecks() {
  for (const [workflow, names] of Object.entries(requiredMainChecks)) {
    const result = api('repos/' + repo + '/actions/workflows/' + workflow + '/runs?head_sha=' + sha + '&branch=main&event=push&per_page=1')
    verifyRun(workflow, sha, result.workflow_runs)
    const run = result.workflow_runs[0]
    const jobs = api('--paginate', '--slurp', 'repos/' + repo + '/actions/runs/' + run.id + '/jobs?filter=latest&per_page=100').flatMap(page => page.jobs)
    verifyJobs(workflow, names, jobs)
    console.log('Verified required check: ' + workflow + ' #' + run.id)
  }
}

if (mode === 'checks') {
  verifyChecks()
} else if (mode === 'publish') {
  const version = JSON.parse(readFileSync('package.json', 'utf8')).version
  const prerelease = releaseChannel(version) === 'prerelease'
  if (tag !== 'v' + version || process.env.GITHUB_ACTIONS !== 'true' || process.env.GITHUB_REPOSITORY !== repo || process.env.GITHUB_REF !== 'refs/tags/' + tag || execFileSync('git', ['rev-parse', process.env.GITHUB_SHA + '^{commit}'], { encoding: 'utf8' }).trim() !== sha) {
    throw new Error('Publication requires the exact GitHub Actions version-tag event')
  }
  verifyChecks()
  const base = 'repos/' + repo
  const verifyTag = () => {
    let ref = api(base + '/git/ref/tags/' + encodeURIComponent(tag)).object
    for (let i = 0; ref.type === 'tag' && i < 5; i++) ref = api(base + '/git/tags/' + ref.sha).object
    if (ref.type !== 'commit' || ref.sha !== sha) throw new Error('Remote tag no longer targets the validated commit')
  }
  if (repo !== 'melloxyz/IdleProject') throw new Error('Unexpected release repository')
  const expected = parseChecksumManifest(readFileSync('release-assets/SHA256SUMS.txt'))
  const names = readdirSync('release-assets').sort()
  if (JSON.stringify(names) !== JSON.stringify([...expected.keys(), 'SHA256SUMS.txt'].sort())) throw new Error('Checksum inventory mismatch')
  const files = []
  for (const name of names) {
    const path = join('release-assets', name)
    const stat = statSync(path)
    if (!stat.isFile() || !stat.size) throw new Error('Invalid release file: ' + name)
    const hash = createHash('sha256')
    for await (const chunk of createReadStream(path)) hash.update(chunk)
    const digest = hash.digest('hex')
    if (expected.has(name) && expected.get(name) !== digest) throw new Error('Local checksum mismatch: ' + name)
    files.push({ name, size: stat.size, digest: 'sha256:' + digest })
  }
  // Independently require the five actual packaged runtime reports before any draft write.
  execFileSync(process.execPath,['scripts/check-security-evidence.mjs','runtime','runtime-evidence','release-assets/SHA256SUMS.txt'],{stdio:'inherit',timeout:30000})
  // The catalog matrix covers real old/new artifact persistence, not deletion/revocation.
  execFileSync(process.execPath,['scripts/run-catalog-artifact-gate.mjs','verify','catalog-evidence','release-assets/SHA256SUMS.txt'],{stdio:'inherit',timeout:420000})
  // Full historical removal/revocation evidence is mandatory. No synthetic or local-pass substitute.
  execFileSync(process.execPath,['scripts/run-catalog-artifact-gate.mjs','distribution','artifact-security-evidence','release-assets/SHA256SUMS.txt'],{stdio:'inherit',timeout:420000})
  // Do not create or mutate any draft without verified provenance for the exact inventory.
  verifyAttestation('release-assets/SHA256SUMS.txt', { tag, sha })
  const findRelease = () => {
    const matches = pages(base + '/releases?per_page=100').filter(release => release.tag_name === tag)
    if (matches.length > 1) throw new Error('Multiple releases for tag')
    return matches[0] ?? null
  }
  const adapter = {
    verifyTag,
    findRelease,
    listAssets: id => pages(base + '/releases/' + id + '/assets?per_page=100'),
    createDraft: () => {
      verifyTag()
      const created = api('-X', 'POST', base + '/releases', ...draftCreationFields(tag, prerelease))
      verifyTag()
      return confirmCreatedDraft(created, tag, prerelease, findRelease,
        () => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 2000))
    },
    upload: (id, name) => {
      const current = findRelease()
      if (current?.id !== id || !current.draft) throw new Error('Draft changed before upload')
      gh('release', 'upload', tag, join('release-assets', name), '--repo', repo)
    },
    publish: id => api('-X', 'PATCH', base + '/releases/' + id, '-F', 'draft=false', '-f', 'make_latest=' + (prerelease ? 'false' : 'legacy'))
  }
  console.log(executePublication(adapter, files, tag, prerelease))
} else throw new Error('Expected checks or publish')
