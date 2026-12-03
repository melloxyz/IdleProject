import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import { compareVersions, parseVersion } from './release-policy.mjs'
import { verifyRun, verifyJobs } from './release-gate.mjs'

const repo = 'melloxyz/IdleProject'
const shaPattern = /^[a-f0-9]{40}$/
export function requiresVersionBump(paths) {
  return paths.some(path => /^(src\/|assets\/|resources\/)/.test(path) && !/\.test\.[cm]?[jt]sx?$/.test(path) ||
    /^(package\.json|pnpm-lock\.yaml|electron-builder\.yml|electron\.vite\.config\.ts|tsconfig(?:\.[^.]+)?\.json)$/.test(path))
}
export function releaseDecision({ previous, version, sha, tags, checksReady }) {
  parseVersion(previous)
  parseVersion(version)
  if (!shaPattern.test(sha)) throw new Error('Invalid release commit')
  const order = compareVersions(version, previous)
  if (order < 0) throw new Error('Release version downgrade')
  if (!order || !checksReady) return { action: 'skip' }
  const tag = 'v' + version
  let existing = false
  for (const entry of tags) {
    if (!entry.tag.startsWith('v')) continue
    parseVersion(entry.tag.slice(1))
    if (compareVersions(entry.tag.slice(1), version) > 0) throw new Error('A newer tag already exists')
    if (entry.tag === tag) {
      if (entry.sha !== sha) throw new Error('Existing tag targets another commit')
      existing = true
    }
  }
  return { action: existing ? 'existing' : 'tag', tag }
}

const run = (command, args) => execFileSync(command, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'], maxBuffer: 16 * 1024 * 1024, timeout: 180_000 }).trim()
const git = (...args) => run('git', args)
const gh = (...args) => run('gh', args)
const api = (...args) => JSON.parse(gh('api', ...args))
const versionAt = ref => JSON.parse(git('show', ref + ':package.json')).version
const required = {
  'ci.yml': ['Quality / ubuntu-24.04', 'Quality / windows-2025'],
  'codeql.yml': ['analyze'],
  'security.yml': ['audit']
}
function requireExactChecks(sha) {
  for (const [workflow, names] of Object.entries(required)) {
    const { workflow_runs: runs } = api('repos/' + repo + '/actions/workflows/' + workflow + '/runs?head_sha=' + sha + '&branch=main&event=push&per_page=1')
    if (!runs[0] || runs[0].status !== 'completed' || runs[0].conclusion !== 'success') {
      console.log('Publication deferred: ' + workflow + ' is not successful for exact commit')
      return false
    }
    verifyRun(workflow, sha, runs)
    const jobs = api('--paginate', '--slurp', 'repos/' + repo + '/actions/runs/' + runs[0].id + '/jobs?filter=latest&per_page=100').flatMap(page => page.jobs)
    verifyJobs(workflow, names, jobs)
  }
  return true
}
function cli() {
  const [mode, sha] = process.argv.slice(2)
  if (!shaPattern.test(sha ?? '')) throw new Error('Expected exact commit SHA')
  const version = JSON.parse(readFileSync('package.json', 'utf8')).version
  if (mode === 'check') {
    const previous = versionAt(sha)
    const paths = git('diff', '--name-only', '--no-renames', sha, 'HEAD').split('\n').filter(Boolean)
    if (compareVersions(version, previous) < 0 || requiresVersionBump(paths) && compareVersions(version, previous) <= 0) {
      throw new Error('Distributable changes require a higher package version and release notes before merge')
    }
    return
  }
  if (mode !== 'activate' || process.env.GITHUB_ACTIONS !== 'true' || process.env.GITHUB_REPOSITORY !== repo ||
      process.env.GITHUB_EVENT_NAME !== 'workflow_run' || git('rev-parse', 'HEAD') !== sha) throw new Error('Activation requires trusted main workflow completion')
  const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8')).workflow_run
  if (event.event !== 'push' || event.head_branch !== 'main' || event.head_repository?.full_name !== repo ||
      event.head_sha !== sha || event.conclusion !== 'success') throw new Error('Unexpected triggering workflow')
  git('merge-base', '--is-ancestor', sha, 'refs/remotes/origin/main')
  const previous = versionAt(sha + '^1')
  if (compareVersions(version, previous) === 0) { console.log('No version change; no release'); return }
  if (!requireExactChecks(sha)) return
  const tags = git('tag', '--list', 'v*').split('\n').filter(Boolean).map(tag => ({ tag, sha: git('rev-parse', 'refs/tags/' + tag + '^{commit}') }))
  const decision = releaseDecision({ previous, version, sha, tags, checksReady: true })
  if (decision.action === 'skip') return
  const tag = decision.tag
  if (decision.action === 'tag') {
    const created = api('-X', 'POST', 'repos/' + repo + '/git/refs', '-f', 'ref=refs/tags/' + tag, '-f', 'sha=' + sha)
    if (created.ref !== 'refs/tags/' + tag || created.object?.sha !== sha) throw new Error('Tag creation response mismatch')
  }
  const { workflow_runs: runs } = api('repos/' + repo + '/actions/workflows/release.yml/runs?head_sha=' + sha + '&per_page=100')
  if (runs.some(run => run.head_sha === sha && run.head_branch === tag && ['push', 'workflow_dispatch'].includes(run.event))) {
    console.log('Release run already exists; inspect or rerun it instead of duplicating publication')
    return
  }
  // GITHUB_TOKEN-created tags do not trigger push workflows; dispatch on the exact tag.
  gh('workflow', 'run', 'release.yml', '--repo', repo, '--ref', tag)
  console.log('Dispatched release for ' + tag + ' at ' + sha)
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) cli()
