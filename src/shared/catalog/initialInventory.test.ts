import { describe, expect, it } from 'vitest'
import { readFileSync,lstatSync,realpathSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { resolve,dirname } from 'node:path'
import { parseCatalog } from './validation'
import { validateCatalogPublication,assertCatalogRevision } from './publication'
import { categoryLabel } from './hubView'
import { LOCALES } from '../types'
import { IMAGE_LIMIT } from '../../main/catalog/disk'
import { gameAccountPolicy } from '../gameAccountPolicy'

describe('publishable catalog inventory',()=>{
  it('features the three official games with separate referral URLs and known local policies',()=>{
    const catalog=parseCatalog(readFileSync('catalog/games.json','utf8'))
    expect(catalog.entries.map(entry=>[entry.id,entry.enabled,entry.featuredOrder])).toEqual([
      ['pokeidle-io',true,1],['pokeafk-io',true,2],['idle-poke-moon',true,3]
    ])
    for (const entry of catalog.entries) {
      expect(new URL(entry.canonicalUrl).search).toBe('')
      expect(entry.referral?.url).not.toBe(entry.canonicalUrl)
      expect(gameAccountPolicy(entry.canonicalUrl)?.terms).toBeTruthy()
    }
    expect(catalog.entries[2].referral?.url).toBe('https://idlepokemoon.com.br/login?ref=SP7LFLU')
  })
  it('validates every reviewed listing and actual bundled raster, independently of inventory size or referral choices',()=>{
    const root=realpathSync('catalog/assets')
    const next=parseCatalog(readFileSync('catalog/games.json','utf8'))
    validateCatalogPublication(next,path=>{
      const file=resolve(path)
      const stat=lstatSync(file)
      if(!stat.isFile() || stat.size>IMAGE_LIMIT || dirname(realpathSync(file))!==root)throw Error('Unsafe or oversized catalog asset: '+path)
      return readFileSync(file)
    })
    const base=process.env.CATALOG_BASE_SHA
    if(base && base!=='0000000000000000000000000000000000000000') {
      if(!/^[a-f0-9]{40}$/.test(base))throw Error('Invalid catalog baseline')
      const previous=parseCatalog(execFileSync('git',['show',base+':catalog/games.json'],{encoding:'utf8',maxBuffer:2*1024*1024}))
      assertCatalogRevision(previous,next)
    }
  })
  it('localizes category labels and leaves other categories readable',()=>{
    for(const locale of LOCALES) {
      expect(categoryLabel(locale,'pokemon')).toBe('Pok\u00e9mon')
      expect(categoryLabel(locale,'tibia')).toBe('Tibia')
      expect(categoryLabel(locale,'idle-rpg')).toBe('idle rpg')
    }
  })
})
