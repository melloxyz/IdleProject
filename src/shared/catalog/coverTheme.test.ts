import { describe, expect, it } from 'vitest'
import { coverTheme } from './coverTheme'

describe('catalog artwork fallback theme', () => {
  it.each([
    [['pokemon'],['idle','mmorpg'],'pokemon'],
    [[],['idle','pokemon'],'pokemon'],
    [['tibia'],['idle','rpg'],'tibia'],
    [[],['strategy'],'strategy'],
    [[],['simulation'],'simulation'],
    [[],['mmorpg','idle'],'rpg'],
    [[],['idle'],'idle'],
    [[],['unknown'],'generic'],
    [[],[],'generic']
  ] as const)('selects a bounded theme from category or tags %#', (categories,tags,theme) => {
    expect(coverTheme({categories:[...categories],tags:[...tags]})).toBe(theme)
  })
})
