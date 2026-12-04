import base from '../electron.vite.config.ts'
import { resolve } from 'node:path'
if(process.env.IDLEPROJECT_VERIFY_COMPANION_BUILD!=='1')throw Error('Explicit Companion verification build required')
const helper=resolve('scripts/companion-sustained-fixture.mjs').replaceAll('\\','/')
export default {...base,main:{...base.main,plugins:[{
  name:'idleproject-companion-sustained',enforce:'pre',
  transform(source,id){
    const path=id.replaceAll('\\','/').split('?')[0]
    if(path.endsWith('/src/main/uiVerify.ts')){
      const marker="      console.log('Verified automatic RMT v6: delayed first page and fresh catalog, exact gold minimum, stale/gem exclusion, separate tabs, scope consent, no trade, restored modal and independent cadence')"
      if(source.split(marker).length!==2)throw Error('Companion fixture anchor changed')
      return {code:'import {measureCompanionSustained} from '+JSON.stringify(helper)+'\n'+source.replace(marker,marker+`
      await measureCompanionSustained({win,run,state,until,pcClick,openCompanion,createCompanion,pcA,pcB,pcTab,pcUrl,secondContents,liveCommand})
      await run('window.idleproject.dispatch('+JSON.stringify({type:'tab/delete',id:pcTab,wipeAccounts:true})+')')
      return
`),map:null}
    }
    if(path.endsWith('/src/main/extensions/pokeidle/liveCompanion.ts')){
      const marker='        const hud=await this.broker.read(lease)'
      if(source.split(marker).length!==2)throw Error('Companion read anchor changed')
      return {code:source.replace(marker,`
        const probe=Reflect.get(globalThis,'__companionSustained')
        const start=performance.now()
        const hud=await this.broker.read(lease)
        if(probe)probe.push({at:start,durationMs:performance.now()-start,inventory:this.scanRequested,market:this.marketRequested})
`),map:null}
    }
  }
},...base.main.plugins]}}
