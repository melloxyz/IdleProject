import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const manifest = JSON.parse(await readFile(new URL('../screenshots.json', import.meta.url), 'utf8'))
assert.deepEqual(Object.keys(manifest).sort(), ['extension-center', 'overview', 'session-detail', 'tab-switch', 'workspace-dual'])

for (const [id, capture] of Object.entries(manifest)) {
  assert.equal(capture.path, `media/${id}.webp`)
  assert.match(capture.version, /^v\d+\.\d+\.\d+$/)
  assert(capture.alt.en.trim() && capture.alt['pt-BR'].trim(), `${id} needs both translations`)
  const image = await readFile(new URL(`../public/${capture.path}`, import.meta.url))
  assert.equal(image.toString('ascii', 0, 4), 'RIFF', `${id} has an invalid WebP container`)
  assert.equal(image.toString('ascii', 8, 12), 'WEBP', `${id} is not WebP`)
  assert(Number.isInteger(capture.width) && capture.width > 0, `${id} needs a width in pixels`)
  assert(Number.isInteger(capture.height) && capture.height > 0, `${id} needs a height in pixels`)
}

console.log("Verified " + Object.keys(manifest).length + " screenshot assets and bilingual metadata.")
