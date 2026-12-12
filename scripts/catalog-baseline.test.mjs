import {test} from 'node:test'
import assert from 'node:assert/strict'
import {selectCatalogBaseline} from './catalog-baseline.mjs'
test('selects newest earlier stable ancestor version, not tag ordering or prerelease',()=>{
 assert.equal(selectCatalogBaseline('0.4.35',['v0.4.9','v0.4.33','v0.4.34','v0.4.35','v0.4.36','v0.4.34-beta.1','not-a-release']),'v0.4.34')
 assert.equal(selectCatalogBaseline('0.4.34',['v0.4.34','v0.4.9','v0.4.33']),'v0.4.33')
 for(const tags of [[],['v0.4.35','v0.4.36'],['v0.4.34-beta.1']])assert.throws(()=>selectCatalogBaseline('0.4.35',tags))
 assert.throws(()=>selectCatalogBaseline('0.4.35-beta.1',['v0.4.34']))
})
