import { describe, expect, it } from 'vitest'
import { applyAction, emptySnapshot, exportGameList, exportMetadata } from './workspace'
import { decodeWorkspace } from './workspaceDocument'
import { partitionForAccount } from './partition'
import { scanPrivacyMarkers } from './privacyEvidence'
import { privacyMetadataUrl } from './privacyMetadata'

// Synthetic acceptance contracts; no real credentials are used.
const marker = 'as2-fixture-url-marker-00000001'
function syntheticWorkspace() {
  const baseUrl='https://game.invalid/play?ref=public-example&token='+marker
  const tab=applyAction(emptySnapshot(),{type:'tab/create',id:'as2-tab',name:'Synthetic',baseUrl})
  return applyAction(tab,{type:'account/create',tabId:'as2-tab',id:'as2-account',name:'Synthetic',url:'https://game.invalid/login#access_token='+marker})
}
describe('AS2 approved privacy contracts',()=>{
  it('workspace export excludes recognizable URL credential markers',()=>{
    const exported=JSON.stringify(exportMetadata(syntheticWorkspace()))
    expect(scanPrivacyMarkers([{id:'export',content:exported}],[marker]).ok).toBe(true)
  })
  it('game list export excludes recognizable URL credential markers',()=>{
    const exported=JSON.stringify(exportGameList(syntheticWorkspace()))
    expect(scanPrivacyMarkers([{id:'export',content:exported}],[marker]).ok).toBe(true)
  })
  it('external metadata import does not automatically reuse a local authenticated partition',()=>{
    const snapshot=syntheticWorkspace()
    const external=decodeWorkspace(exportMetadata(snapshot),'import')
    const ids=Object.values(external.accounts).map(a=>partitionForAccount(a.id))
    expect(ids.includes(partitionForAccount('as2-account'))).toBe(false)
  })
  it('preserves public URLs and referral parameters while removing sensitive query and fragment keys',()=>{
    const safe='https://game.invalid/play?ref=public-example&lang=pt#map'
    expect(privacyMetadataUrl(safe)).toBe(safe)
    const url=privacyMetadataUrl('https://game.invalid/play?ref=public-example&ACCESS%5Ftoken='+marker+'#/route?refresh_token='+marker+'&tab=1')
    expect(url).not.toContain(marker)
    expect(url).toContain('ref=public-example')
    expect(url).toContain('#/route?tab=1')
  })
  it('remaps account order and active selection and creates different identities on repeated imports',()=>{
    const snapshot=syntheticWorkspace()
    const first=decodeWorkspace(exportMetadata(snapshot),'import')
    const second=decodeWorkspace(exportMetadata(snapshot),'import')
    const id=Object.keys(first.accounts)[0]
    expect(first.tabs[0].accountOrder).toEqual([id])
    expect(first.tabs[0].activeAccountId).toBeNull() // Metadata exports deliberately omit active selection.
    const full=decodeWorkspace(snapshot,'import')
    expect(full.tabs[0].activeAccountId).toBe(Object.keys(full.accounts)[0])
    expect(first.accounts[id].id).toBe(id)
    expect(first.accounts[id].status).toBe('closed')
    expect(Object.keys(second.accounts)).not.toContain(id)
    expect(JSON.stringify(first)).not.toContain(marker)
  })
  it('trusted local recovery retains the canonical identity',()=>{
    const local=decodeWorkspace(syntheticWorkspace(),'disk')
    expect(Object.hasOwn(local.accounts,'as2-account')).toBe(true)
  })
})
