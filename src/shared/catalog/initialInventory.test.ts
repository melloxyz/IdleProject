import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { parseCatalog } from './validation'
import { primaryCatalogUrl, categoryLabel } from './hubView'
import { LOCALES } from '../types'
import { rasterInfo, verifyRaster } from '../../main/catalog/raster'

const inventory = () => parseCatalog(readFileSync('catalog/games.json', 'utf8'))
describe('initial curated inventory', () => {
  const expected = [
    ['pokeidle-io', 'https://pokeidle.io/', 'https://pokeidle.io/?ref=YQNZNDA', 'pokemon'],
    ['poke-idle-world', 'https://poke.idleworld.online/', 'https://poke.idleworld.online/?ref=TAWD4KX', 'pokemon'],
    ['poke-legacy-online', 'https://pokelegacyonline.com.br/', 'https://pokelegacyonline.com.br/?ref=231AD2FBC7', 'pokemon'],
    ['baiak-idle', 'https://baiakidle.com/', 'https://baiakidle.com/?ref=XBEESDYT', 'tibia']
  ] as const
  it.each(expected)('preserves canonical URL and prioritizes disclosed referral for %s', (id, official, referral, category) => {
    const entry = inventory().entries.find(e=>e.id===id)!
    expect(entry).toBeDefined()
    expect(entry.canonicalUrl).toBe(official)
    expect(entry.referral?.url).toBe(referral)
    expect(primaryCatalogUrl(entry)).toBe(referral)
    expect(entry.categories).toContain(category)
    expect(entry.partner).toBeUndefined()
    if(id==='pokeidle-io') expect(entry.featuredOrder).toBe(1)
    expect(entry.referral?.disclosure.en).toBeTruthy()
    expect(primaryCatalogUrl({...entry,referral:undefined})).toBe(official)
  })
  it('bundled covers are verified raster files within the size and dimension budget', () => {
    for(const entry of inventory().entries) {
      if(!expected.some(([id])=>id===entry.id)) continue
      const image=entry.image!
      expect(image.kind).toBe('asset')
      if(image.kind!=='asset') throw new Error('Expected cover')
      const data=readFileSync(image.path)
      expect(image.path).toMatch(/\.webp$/)
      expect(data.length).toBeLessThan(100*1024)
      expect(verifyRaster(data,image.path,image.sha256)).not.toBeNull()
      expect(rasterInfo(data)).toMatchObject({width:640,height:360})
    }
  })
  it('localizes category labels and leaves other categories readable',()=>{
    for(const locale of LOCALES) {
      expect(categoryLabel(locale,'pokemon')).toBe('Pokémon')
      expect(categoryLabel(locale,'tibia')).toBe('Tibia')
      expect(categoryLabel(locale,'idle-rpg')).toBe('idle rpg')
    }
  })
})
