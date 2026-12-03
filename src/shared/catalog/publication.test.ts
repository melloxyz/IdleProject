import { describe, expect, it } from 'vitest'
import { validateCatalogPublication, assertCatalogRevision } from './publication'
import { parseCatalog } from './validation'
import { hashBytes } from '../../main/catalog/disk'

const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNwSGgAAAIEASHL15SiAAAAAElFTkSuQmCC','base64')
const entry={id:'example-game',name:'Example',description:{en:'Example game'},canonicalUrl:'https://example.com/',categories:['idle'],tags:[],enabled:true,reviewedAt:'2026-12-03',sources:['https://example.com/'],image:{kind:'asset',path:'catalog/assets/example-game.png',sha256:hashBytes(png)}}
const catalog=parseCatalog(JSON.stringify({schemaVersion:1,revision:1,entries:[entry]}))
describe('catalog publication guard',()=>{
  it('accepts any reviewed inventory, including disabled entries, no covers and empty inventory',()=>{
    expect(()=>validateCatalogPublication(catalog,()=>png)).not.toThrow()
    expect(()=>validateCatalogPublication({...catalog,entries:[]},()=>{throw Error('unexpected read')})).not.toThrow()
    expect(()=>validateCatalogPublication({...catalog,entries:[{...catalog.entries[0],enabled:false,image:undefined}]},()=>{throw Error('unexpected read')})).not.toThrow()
  })
  it('rejects missing or mismatched asset bytes and invalid raster',()=>{
    expect(()=>validateCatalogPublication(catalog,()=>{throw Error('missing')})).toThrow()
    expect(()=>validateCatalogPublication(catalog,()=>Buffer.from('bad'))).toThrow()
    const bytes=Buffer.from('not an image')
    expect(()=>validateCatalogPublication({...catalog,entries:[{...catalog.entries[0],image:{kind:'asset',path:'catalog/assets/example-game.png',sha256:hashBytes(bytes)}}]},()=>bytes)).toThrow()
  })
  it('requires higher revision for changed inventory and rejects downgrade',()=>{
    expect(()=>assertCatalogRevision(catalog,catalog)).not.toThrow()
    expect(()=>assertCatalogRevision(catalog,{...catalog,revision:2,entries:[]})).not.toThrow()
    expect(()=>assertCatalogRevision(catalog,{...catalog,entries:[]})).toThrow()
    expect(()=>assertCatalogRevision(catalog,{...catalog,revision:0})).toThrow()
  })
})
