import { releaseChannel } from './release-policy.mjs'
import { assetInfo, buildMetadata, metadataNames, validateBlockmap } from './release-metadata.mjs'
import { readFileSync, readdirSync, mkdirSync, copyFileSync, statSync, writeFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'

const version = JSON.parse(readFileSync('package.json', 'utf8')).version
const prefix = 'IdleProject-' + version
const setup = prefix + '-setup-x64.exe'
const platforms = {
  'win-x64': [setup, prefix + '-portable-x64.exe', setup + '.blockmap'],
  'mac-x64': [prefix + '-mac-x64.dmg'],
  'mac-arm64': [prefix + '-mac-arm64.dmg'],
  'linux-x64': [prefix + '-linux-x86_64.AppImage']
}
releaseChannel(version)
const [mode, arg] = process.argv.slice(2)
if (mode === 'channel') {
  console.log(releaseChannel(arg))
} else if (mode === 'tag') {
  if (!/^v\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(arg ?? '') || arg !== 'v' + version) throw new Error('Tag must exactly match package.json version')
  console.log('Version tag verified: ' + arg)
} else if (mode === 'collect') {
  if (!Object.hasOwn(platforms, arg)) throw new Error('Unknown platform')
  for (const name of platforms[arg]) {
    const path = join('dist', name)
    if (!statSync(path).isFile() || statSync(path).size < (name.endsWith('.blockmap') ? 1 : 1_000_000)) throw new Error('Invalid artifact: ' + name)
  }
  if (arg === 'win-x64') validateBlockmap(join('dist', setup + '.blockmap'), statSync(join('dist', setup)).size)
  mkdirSync('release-assets', { recursive: true })
  for (const name of platforms[arg]) copyFileSync(join('dist', name), join('release-assets', name))
} else if (mode === 'finalize') {
  const dir = 'release-assets'
  const raw = [...Object.values(platforms).flat(), ...Object.keys(platforms).map(id => 'sbom-' + id + '.json')].sort()
  const generated = [...metadataNames(version, platforms), 'SHA256SUMS.txt'].sort()
  const actual = readdirSync(dir).sort()
  if (JSON.stringify(raw) !== JSON.stringify(actual) && JSON.stringify([...raw, ...generated].sort()) !== JSON.stringify(actual)) throw new Error('Incomplete or unexpected release assets: ' + actual.join(', '))
  const inventory = new Map()
  for (const name of raw) {
    const info = await assetInfo(dir, name)
    if (name.endsWith('.json')) {
      const bom = JSON.parse(readFileSync(join(dir, name), 'utf8'))
      if (bom.bomFormat !== 'CycloneDX' || bom.metadata?.component?.version !== version || !bom.components?.length) throw new Error('Invalid SBOM: ' + name)
    } else if (!name.endsWith('.blockmap') && info.size < 1_000_000) throw new Error('Invalid binary size: ' + name)
    inventory.set(name, info)
  }
  validateBlockmap(join(dir, setup + '.blockmap'), inventory.get(setup).size)
  const metadata = buildMetadata(version, platforms, inventory, readFileSync('CHANGELOG.md', 'utf8'))
  const sums = new Map([...inventory].map(([name, info]) => [name, info.sha256]))
  for (const [name, value] of metadata) sums.set(name, createHash('sha256').update(value).digest('hex'))
  const checksum = [...sums].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([name, hash]) => hash + '  ' + name).join('\n') + '\n'
  metadata.set('SHA256SUMS.txt', checksum)
  for (const [name, value] of metadata) {
    const path = join(dir, name)
    if (existsSync(path) && readFileSync(path, 'utf8') !== value) throw new Error('Conflicting generated metadata: ' + name)
  }
  for (const [name, value] of metadata) {
    const path = join(dir, name)
    if (!existsSync(path)) writeFileSync(path, value, { flag: 'wx' })
  }
  console.log('All expected release assets, notes, manifests and checksums verified')
} else throw new Error('Expected channel, tag, collect or finalize')
