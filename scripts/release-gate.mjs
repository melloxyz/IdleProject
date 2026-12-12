export const requiredMainChecks=Object.freeze({
  'ci.yml':Object.freeze(['Quality / ubuntu-24.04','Quality / windows-2025','App Security / Electron']),
  'codeql.yml':Object.freeze(['analyze']),
  'security.yml':Object.freeze(['audit'])
})

export function verifyRun(name, sha, runs) {
  const run = runs[0]
  if (!run || run.head_sha !== sha || run.head_branch !== 'main' || run.event !== 'push' || run.status !== 'completed' || run.conclusion !== 'success') {
    throw new Error('Required main push check not successful: ' + name)
  }
}
// The tag must already exist and be verified by the caller. Do not pass a
// target_commitish: GitHub may require workflow-write permission for a
// historical commit with a workflow tree different from the default branch.
export function draftCreationFields(tag, prerelease) {
  return ['-f', 'tag_name=' + tag, '-f', 'name=' + tag,
    '-F', 'body=@release-assets/release-notes.txt', '-F', 'draft=true',
    '-F', 'prerelease=' + prerelease, '-f', 'make_latest=false']
}

export function confirmCreatedDraft(created, tag, prerelease, find, wait) {
  const matches = value => value && Number.isSafeInteger(value.id) && value.id > 0 &&
    value.tag_name === tag && value.draft === true && value.prerelease === prerelease
  if (!matches(created)) throw new Error('Unexpected draft creation response')
  for (let attempt = 0; attempt < 6; attempt++) {
    const current = find()
    if (current) {
      if (!matches(current) || current.id !== created.id) throw new Error('Draft changed after creation')
      return current
    }
    if (attempt < 5) wait()
  }
  throw new Error('Draft not visible after bounded confirmation; rerun publication')
}

export function publicationPlan(release, assets, files, tag, prerelease) {
  const expected = new Map(files.map(file => [file.name, file]))
  if (!release) {
    if (assets.length) throw new Error('Unexpected release assets')
    return { action: 'create', missing: files.map(file => file.name) }
  }
  if (release.tag_name !== tag || release.prerelease !== prerelease || typeof release.draft !== 'boolean') throw new Error('Release metadata conflict')
  const seen = new Set()
  for (const asset of assets) {
    const file = expected.get(asset.name)
    if (!file || seen.has(asset.name) || asset.state !== 'uploaded' || asset.size !== file.size || asset.digest !== file.digest) {
      throw new Error('Conflicting release asset: ' + asset.name)
    }
    seen.add(asset.name)
  }
  const missing = files.filter(file => !seen.has(file.name)).map(file => file.name)
  if (!release.draft && missing.length) throw new Error('Published release is incomplete; never mutate published assets')
  return { action: release.draft ? 'resume' : 'noop', missing }
}


// All mutations are behind an adapter so interrupted uploads can be tested offline.
export function executePublication(api, files, tag, prerelease) {
  api.verifyTag()
  let release = api.findRelease()
  let plan = publicationPlan(release, release ? api.listAssets(release.id) : [], files, tag, prerelease)
  if (plan.action === 'noop') return 'Already published; no changes'
  if (plan.action === 'create') {
    release = api.createDraft()
    if (!release?.draft) throw new Error('Expected a newly created draft')
    plan = publicationPlan(release, api.listAssets(release.id), files, tag, prerelease)
  }
  for (const name of plan.missing) {
    api.verifyTag()
    api.upload(release.id, name)
  }
  const current = api.findRelease()
  if (!current || current.id !== release.id || !current.draft) throw new Error('Draft changed during upload')
  const final = publicationPlan(current, api.listAssets(current.id), files, tag, prerelease)
  if (final.missing.length) throw new Error('Draft assets incomplete; publication blocked')
  api.verifyTag()
  const published = api.publish(current.id)
  if (published.draft !== false || published.tag_name !== tag || published.prerelease !== prerelease) throw new Error('Unexpected publication response')
  return 'Release published with verified assets'
}

export function verifyJobs(workflow, required, jobs) {
  for (const name of required) {
    const matches = jobs.filter(job => job.name === name)
    if (matches.length !== 1 || matches[0].status !== 'completed' || matches[0].conclusion !== 'success') {
      throw new Error('Required job not successful: ' + workflow + ' / ' + name)
    }
  }
}
