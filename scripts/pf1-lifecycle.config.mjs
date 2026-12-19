import { resolve } from 'node:path'
import base from '../electron.vite.config.ts'
if (process.env.IDLEPROJECT_VERIFY_PF1_LIFECYCLE_BUILD !== '1') throw Error('Explicit PF1 verification build required')
const fixture = resolve('scripts/pf1-lifecycle-fixture.mjs')
export default {...base, main:{...base.main,plugins:[{
  name:'idleproject-pf1-lifecycle-fixture',
  enforce:'pre',
  resolveId(source,importer){
    if(source==='./performanceVerify' && importer?.replaceAll('\\','/').endsWith('/src/main/index.ts')) return fixture
  }
},...base.main.plugins]}}
