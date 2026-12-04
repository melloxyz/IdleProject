import { resolve } from 'node:path'
import base from '../electron.vite.config.ts'

// This alternative config is used only by the dedicated disposable CI job.
// The normal distribution config and production source remain unchanged.
if (process.env.IDLEPROJECT_VERIFY_SUSTAINED_BUILD !== '1') throw Error('Explicit sustained verification build required')
const fixture = resolve('scripts/performance-sustained-fixture.mjs')
export default {
  ...base,
  main: {
    ...base.main,
    plugins: [{
      name: 'idleproject-sustained-fixture',
      enforce: 'pre',
      resolveId(source, importer) {
        if (source === './performanceVerify' && importer?.replaceAll('\\','/').endsWith('/src/main/index.ts')) return fixture
      }
    }, ...base.main.plugins]
  }
}
