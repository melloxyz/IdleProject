import {resolve} from 'node:path'
import base from '../electron.vite.config.ts'
if(process.env.IDLEPROJECT_AS4_IDLE_SHELL_BUILD!=='1')throw Error('Explicit idle shell verification build required')
const fixture=resolve('scripts/idle-shell-fixture.mjs')
export default {...base,main:{...base.main,plugins:[{name:'idleproject-idle-shell-fixture',enforce:'pre',resolveId(source,importer){
 if(source==='./performanceVerify'&&importer?.replaceAll('\\','/').endsWith('/src/main/index.ts'))return fixture
}},...base.main.plugins]}}
