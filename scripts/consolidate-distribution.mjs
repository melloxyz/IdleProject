import { execFileSync } from 'node:child_process'
import { lstat, mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { consolidateArtifactEvidence, expectedArtifacts } from './artifact-security-gate.mjs'
import { parseChecksumManifest } from './release-trust.mjs'

const [candidateManifest, baselineManifest, tag, baselineCommit, output] = process.argv.slice(2)
const version = JSON.parse(await readFile('package.json', 'utf8')).version
const sha = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
if (process.env.GITHUB_SHA !== sha || !tag?.startsWith('v')) throw Error('Distribution checkout mismatch')
async function loadReport(path) {
  const stat = await lstat(path)
  if (!stat.isFile() || stat.size < 2 || stat.size > 65536) throw Error('Invalid native evidence file')
  return JSON.parse(await readFile(path, 'utf8'))
}
const bundles = []
for (const target of Object.keys(expectedArtifacts(version))) {
  bundles.push({
    runtime: await loadReport(join('runtime-evidence', 'artifact-runtime-' + target, 'artifact-runtime.json')),
    catalog: await loadReport(join('catalog-evidence', 'catalog-transition-' + target, 'catalog-transition.json')),
    storage: await loadReport(join('native-evidence', target, 'storage.json')),
    revocation: await loadReport(join('native-evidence', target, 'revocation.json'))
  })
}
const reports = consolidateArtifactEvidence({
  version, sha, manifest: parseChecksumManifest(await readFile(candidateManifest)), bundles,
  baseline: { version: tag.slice(1), sha: baselineCommit, manifest: parseChecksumManifest(await readFile(baselineManifest)) }
})
await mkdir(output)
for (const report of reports) {
  const dir = join(output, 'artifact-security-' + report.target)
  await mkdir(dir)
  await writeFile(join(dir, 'artifact-security.json'), JSON.stringify(report, null, 2), { flag: 'wx' })
}
