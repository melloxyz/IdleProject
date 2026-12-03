import { readFileSync, statSync, createReadStream } from 'node:fs'
import { createHash } from 'node:crypto'
import { gunzipSync } from 'node:zlib'
import { join } from 'node:path'
import { releaseChannel } from './release-policy.mjs'

export function releaseNotes(changelog, version) {
  const source = changelog.replace(/\r\n/g, '\n')
  const headings = [...source.matchAll(/^## \[([^\]\n]+)\](?: - (\d{4}-\d{2}-\d{2}))?[ \t]*$/gm)]
  if (headings[0]?.[1] !== 'Unreleased' || headings[1]?.[1] !== version || headings.filter(h => h[1] === version).length !== 1) throw new Error('Changelog version mismatch')
  const heading = headings[1]
  const date = heading[2]
  if (!date || !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date) throw new Error('Invalid release date')
  const body = source.slice(heading.index + heading[0].length, headings[2]?.index ?? source.length).trim()
  if (!body || body.length > 16000) throw new Error('Missing or oversized release notes')
  const sections = []
  let current = { title: 'Overview', items: [] }
  for (const line of body.split('\n')) {
    const text = line.trim()
    if (!text) continue
    // A deliberately narrow plain-text subset: no markup, links, mentions or invisible controls.
    if (/[<>&@[\]\x60\\\u202a-\u202e\u2066-\u2069]/u.test(text) || /(?:https?:\/\/|www\.)/i.test(text) || [...text].some(c => c.codePointAt(0) < 32 || (c.codePointAt(0) >= 127 && c.codePointAt(0) <= 159))) throw new Error('Unsafe release notes')
    if (text.startsWith('### ')) {
      if (current.items.length) sections.push(current)
      const title = text.slice(4)
      if (!/^[A-Za-z][A-Za-z0-9 /-]{0,59}$/.test(title)) throw new Error('Invalid release note heading')
      current = { title, items: [] }
    } else {
      const item = text.replace(/^[-*] /, '')
      if (!item || item.length > 1000 || /^[#>]/.test(item)) throw new Error('Invalid release note item')
      current.items.push(item)
    }
  }
  if (current.items.length) sections.push(current)
  if (!sections.length) throw new Error('No release notes')
  const plain = sections.map(section => section.title + ':\n' + section.items.map(item => '- ' + item).join('\n')).join('\n\n') + '\n'
  return { version, date, sections, plain }
}

export function validateBlockmap(path, installerSize) {
  const size = statSync(path).size
  if (size < 1 || size > 8 * 1024 * 1024) throw new Error('Invalid blockmap size')
  const map = JSON.parse(gunzipSync(readFileSync(path), { maxOutputLength: 32 * 1024 * 1024 }).toString('utf8'))
  if (map.version !== '2' || !Array.isArray(map.files) || map.files.length !== 1) throw new Error('Invalid NSIS blockmap')
  const file = map.files[0]
  if (file.name !== 'file' || file.offset !== 0 || !Array.isArray(file.sizes) || !Array.isArray(file.checksums) || !file.sizes.length || file.sizes.length !== file.checksums.length) throw new Error('Invalid blockmap layout')
  let total = 0
  for (let i = 0; i < file.sizes.length; i++) {
    const chunk = file.sizes[i]
    const sum = file.checksums[i]
    if (!Number.isSafeInteger(chunk) || chunk <= 0 || typeof sum !== 'string' || !/^[A-Za-z0-9+/]{24}$/.test(sum)) throw new Error('Invalid blockmap chunk')
    total += chunk
    if (total > installerSize) throw new Error('Blockmap exceeds installer size')
  }
  if (total !== installerSize) throw new Error('Blockmap does not cover exact installer size')
}

export async function assetInfo(dir, name) {
  const path = join(dir, name)
  const stat = statSync(path)
  if (!stat.isFile() || stat.size === 0) throw new Error('Empty asset: ' + name)
  const sha256 = createHash('sha256'), sha512 = createHash('sha512')
  for await (const chunk of createReadStream(path)) {
    sha256.update(chunk)
    sha512.update(chunk)
  }
  return { name, size: stat.size, sha256: sha256.digest('hex'), sha512: sha512.digest('base64') }
}
export function metadataNames(version, platforms) {
  const channel = releaseChannel(version)
  return ['release-notes.json', 'release-notes.txt', channel === 'stable' ? 'latest.yml' : 'prerelease.yml', ...Object.keys(platforms).map(id => 'update-' + channel + '-' + id + '.json')]
}
export function buildMetadata(version, platforms, inventory, changelog) {
  const channel = releaseChannel(version)
  const notes = releaseNotes(changelog, version)
  const json = value => JSON.stringify(value, null, 2) + '\n'
  const result = new Map()
  result.set('release-notes.json', json({ version, date: notes.date, sections: notes.sections }))
  result.set('release-notes.txt', notes.plain)
  const setup = inventory.get(platforms['win-x64'][0])
  // JSON is a YAML-compatible subset, avoiding ambiguous quoting and interpolation.
  result.set(channel === 'stable' ? 'latest.yml' : 'prerelease.yml', json({
    version, files: [{ url: setup.name, sha512: setup.sha512, size: setup.size }],
    path: setup.name, sha512: setup.sha512, releaseDate: notes.date + 'T00:00:00.000Z',
    releaseNotes: notes.plain
  }))
  for (const [platform, names] of Object.entries(platforms)) {
    result.set('update-' + channel + '-' + platform + '.json', json({
      schemaVersion: 1, version, channel, platform,
      updateMode: platform === 'win-x64' ? 'nsis-candidate' : 'manual',
      notes: 'release-notes.json',
      assets: names.map(name => ({ ...inventory.get(name), role: name.endsWith('.blockmap') ? 'blockmap' : name === setup.name ? 'installer' : 'manual-package' }))
    }))
  }
  return result
}
