import { readFileSync, readdirSync, mkdirSync, copyFileSync, statSync, writeFileSync, createReadStream } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'

const version = JSON.parse(readFileSync('package.json', 'utf8')).version
const prefix = 'IdleProject-' + version
const platforms = {
  'win-x64': [prefix + '-setup-x64.exe', prefix + '-portable-x64.exe'],
  'mac-x64': [prefix + '-mac-x64.dmg'],
  'mac-arm64': [prefix + '-mac-arm64.dmg'],
  'linux-x64': [prefix + '-linux-x86_64.AppImage']
}
// Release version policy: no build metadata in distributed filenames or tags.
function releaseChannel(value) {
  const parsed = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/.exec(value ?? '')
  if (!parsed || parsed[4]?.split('.').some(id => /^0\d+$/.test(id))) throw new Error('Invalid release version')
  return parsed[1] === '0' || parsed[4] ? 'prerelease' : 'stable'
}
releaseChannel(version)
const [mode, arg] = process.argv.slice(2)
if (mode === 'channel') {
  console.log(releaseChannel(arg))
} else if (mode === 'tag') {
  if (!/^v\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(arg ?? '') || arg !== 'v' + version) {
    throw new Error('Tag must exactly match package.json version')
  }
  console.log('Version tag verified: ' + arg)
} else if (mode === 'collect') {
  if (!Object.hasOwn(platforms, arg)) throw new Error('Unknown platform')
  mkdirSync('release-assets', { recursive: true })
  for (const name of platforms[arg]) {
    const path = join('dist', name)
    if (!statSync(path).isFile() || statSync(path).size < 1_000_000) throw new Error('Invalid artifact: ' + name)
    copyFileSync(path, join('release-assets', name))
  }
} else if (mode === 'finalize') {
  const expected = [...Object.values(platforms).flat(), ...Object.keys(platforms).map(id => 'sbom-' + id + '.json')].sort()
  const actual = readdirSync('release-assets').sort()
  if (JSON.stringify(expected) !== JSON.stringify(actual)) {
    throw new Error('Incomplete or unexpected release assets: ' + actual.join(', '))
  }
  const sums = []
  for (const name of expected) {
    const path = join('release-assets', name)
    if (!statSync(path).isFile() || statSync(path).size === 0) throw new Error('Empty asset: ' + name)
    if (name.endsWith('.json')) {
      const bom = JSON.parse(readFileSync(path, 'utf8'))
      if (bom.bomFormat !== 'CycloneDX' || bom.metadata?.component?.version !== version || !bom.components?.length) throw new Error('Invalid SBOM: ' + name)
    }
    const hash = createHash('sha256')
    for await (const chunk of createReadStream(path)) hash.update(chunk)
    sums.push(hash.digest('hex') + '  ' + name)
  }
  writeFileSync(join('release-assets', 'SHA256SUMS.txt'), sums.join('\n') + '\n')
  console.log('All expected release assets verified and checksummed')
} else throw new Error('Expected channel, tag, collect or finalize')
