import { describe, expect, it } from 'vitest'
import { initialPage, nextPage, requestedPage, isGamePage, returnFromAppPage } from './appPage'
import { hubText } from './hubView'
import { extensionText } from '../extensions/centerText'
import { marketplaceText } from '../marketplace/text'
import { LOCALES } from '../types'

const tabs = [{id:'a',archived:false},{id:'b',archived:false}]
const archived = [{id:'a',archived:true}]

describe('app page navigation', () => {
  it('preserves empty startup and restored game behavior', () => {
    expect(initialPage([])).toBe('catalog')
    expect(initialPage(archived)).toBe('catalog')
    expect(initialPage(tabs)).toBe('game')
  })
  it('allows Mods even without games, and never returns to an absent game', () => {
    expect(requestedPage('mods', [])).toBe('mods')
    expect(requestedPage('game', [])).toBe('catalog')
    expect(nextPage('mods', null, null, [])).toBe('mods')
    expect(nextPage('game', 'a', null, archived)).toBe('catalog')
  })
  it('retains app pages across snapshot refreshes and returns on changed active game', () => {
    for (const page of ['catalog','mods'] as const) {
      expect(nextPage(page, 'a', 'a', tabs)).toBe(page)
      expect(nextPage(page, 'a', 'b', tabs)).toBe('game')
    }
    expect(nextPage('mods', 'a', null, [])).toBe('mods')
    expect(requestedPage('game', tabs)).toBe('game')
  })
  it('localizes the distinct navigation and Marketplace labels', () => {
    expect(Object.fromEntries(LOCALES.map(locale=>[locale,hubText(locale,'title')]))).toEqual({en:'Catalog',pt:'Catálogo',es:'Catálogo','zh-Hans':'游戏目录'})
    for (const locale of LOCALES) {
      expect(extensionText(locale,'title')).toBe('Mods')
      expect(marketplaceText(locale,'open')).toMatch(/Mods/)
    }
  })
  it('treats neither app page as a native game surface', () => {
    expect(isGamePage('catalog')).toBe(false)
    expect(isGamePage('mods')).toBe(false)
    expect(isGamePage('game')).toBe(true)
  })
})

describe('Performance navigation', () => {
  it('retains Performance with empty, archived or unchanged active game', () => {
    expect(requestedPage('performance', [])).toBe('performance')
    expect(nextPage('performance', null, null, [])).toBe('performance')
    expect(nextPage('performance', 'a', null, archived)).toBe('performance')
    expect(nextPage('performance', 'a', 'a', tabs)).toBe('performance')
    expect(nextPage('performance', 'a', 'missing', tabs)).toBe('performance')
    expect(isGamePage('performance')).toBe(false)
  })
  it('returns to game only for a newly active valid game', () => {
    expect(nextPage('performance', 'a', 'b', tabs)).toBe('game')
    expect(nextPage('performance', null, 'b', tabs)).toBe('game')
  })
  it('returns to Catalog when no valid active game exists', () => {
    expect(returnFromAppPage('performance', null, [])).toBe('catalog')
    expect(returnFromAppPage('performance', 'a', archived)).toBe('catalog')
    expect(returnFromAppPage('performance', 'missing', tabs)).toBe('catalog')
    expect(returnFromAppPage('performance', 'a', tabs)).toBe('game')
    expect(returnFromAppPage('mods', null, [])).toBe('mods')
    expect(returnFromAppPage('catalog', 'a', tabs)).toBe('game')
  })
})