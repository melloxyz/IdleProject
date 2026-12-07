import { readFileSync, writeFileSync } from 'node:fs'
import { compareVersions, parseVersion } from './release-policy.mjs'
import { releaseNotes } from './release-metadata.mjs'

const [mode, value] = process.argv.slice(2)
const pkgText = readFileSync('package.json', 'utf8')
const pkg = JSON.parse(pkgText)
const rawNotes = readFileSync('CHANGELOG.md', 'utf8')
const notes = rawNotes.replace(/\r\n/g, '\n')
parseVersion(pkg.version)
const headings = [...notes.matchAll(/^## \[([^\]\n]+)\](?: - (\d{4}-\d{2}-\d{2}))?\s*$/gm)]
if (headings.length < 2 || headings[0][1] !== 'Unreleased' || headings[0][2] || headings[1][1] !== pkg.version) {
  throw new Error('Changelog must start with Unreleased followed by the package version')
}
const seen = new Set()
for (const [, version, date] of headings.slice(1)) {
  parseVersion(version)
  if (!date || seen.has(version)) throw new Error('Missing release date or duplicate version: ' + version)
  seen.add(version)
}
const pending = notes.slice(headings[0].index + headings[0][0].length, headings[1].index).trim()
const currentNotes = notes.slice(headings[1].index + headings[1][0].length, headings[2]?.index ?? notes.length).trim()
if (!currentNotes) throw new Error('Current version has no changelog notes')
if (mode === 'check') {
  if (value !== undefined && compareVersions(pkg.version, value) < 0) throw new Error('Version downgrade')
  releaseNotes(notes, pkg.version)
  console.log('Version and changelog verified: ' + pkg.version)
} else if (mode === 'prepare') {
  if (compareVersions(value, pkg.version) <= 0 || seen.has(value)) throw new Error('Choose an explicit higher, unused version')
  if (!pending || !/^[-*] \S/m.test(pending)) throw new Error('Add meaningful Unreleased bullet notes first')
  const date = new Date().toISOString().slice(0, 10)
  const nextNotes = notes.slice(0, headings[0].index) + '## [Unreleased]\n\n## [' + value + '] - ' + date + '\n\n' + pending + '\n\n' + notes.slice(headings[1].index)
  const nextPkg = pkgText.replace(/^(\s*"version"\s*:\s*)"[^"]+"/m, '$1"' + value + '"')
  if (JSON.parse(nextPkg).version !== value) throw new Error('Cannot update package version')
  // Use the exact distribution parser before either write. Historical notes may
  // include a rejected unpublished version; only the proposed release is distributed.
  releaseNotes(nextNotes, value)
  // Validate everything before touching either file. Roll back the first write on failure.
  writeFileSync('CHANGELOG.md', rawNotes.includes('\r\n') ? nextNotes.replace(/\n/g, '\r\n') : nextNotes)
  try { writeFileSync('package.json', nextPkg) } catch (error) {
    writeFileSync('CHANGELOG.md', rawNotes)
    throw error
  }
  console.log('Prepared ' + value + '; review and open a version PR. No Git tag or release was created.')
} else throw new Error('Expected check [base-version] or prepare <explicit-version>')
