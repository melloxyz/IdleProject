import { readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const [root] = JSON.parse(readFileSync(0, 'utf8'))
const components = new Map()
const graph = new Map()
const ref = (name, version) => 'pkg:npm/' + name.replace(/^@/, '%40') + '@' + encodeURIComponent(version)
const rootRef = ref(root.name, root.version)
function walk(node, parent) {
  const children = { ...node.dependencies, ...node.optionalDependencies, ...node.devDependencies }
  const edges = graph.get(parent) ?? new Set()
  graph.set(parent, edges)
  for (const [key, child] of Object.entries(children)) {
    if (!child.version) continue
    const name = child.from ?? key
    const id = ref(name, child.version)
    edges.add(id)
    components.set(id, { type: 'library', name, version: child.version, purl: id, 'bom-ref': id })
    if (child.dependencies || child.optionalDependencies || child.devDependencies) walk(child, id)
  }
}
walk(root, rootRef)
const electron = require('electron/package.json')
const electronRef = ref(electron.name, electron.version)
components.set(electronRef, { type: 'framework', name: electron.name, version: electron.version, purl: electronRef, 'bom-ref': electronRef })
graph.get(rootRef).add(electronRef)
const bom = {
  bomFormat: 'CycloneDX', specVersion: '1.6', version: 1,
  metadata: {
    component: { type: 'application', name: root.name, version: root.version, 'bom-ref': rootRef, purl: rootRef },
    properties: [{ name: 'idleproject:scope', value: 'Installed npm source/build dependency graph including bundled renderer dependencies and Electron; not a complete binary inventory' }]
  },
  components: [...components.values()].sort((a, b) => a['bom-ref'].localeCompare(b['bom-ref'])),
  dependencies: [...new Set([rootRef, ...components.keys()])].sort().map(id => ({ ref: id, dependsOn: [...(graph.get(id) ?? [])].sort() }))
}
writeFileSync(process.argv[2], JSON.stringify(bom, null, 2) + '\n')
console.log('SBOM components: ' + components.size)
