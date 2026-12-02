import { describe, expect, it } from 'vitest'
import { defaultGameUrl, DEFAULT_GAME_URL } from './defaultGame'

describe('default game URL', () => {
  it('uses the public PokeIdle homepage without a local setting', () => {
    expect(defaultGameUrl()).toBe(DEFAULT_GAME_URL)
  })
  it('retains a configured referral link', () => {
    expect(defaultGameUrl('https://pokeidle.io/?ref=EXAMPLE')).toBe('https://pokeidle.io/?ref=EXAMPLE')
  })
  it.each(['https://other.example/?ref=EXAMPLE', 'http://pokeidle.io/', 'https://pokeidle.io.evil.example/', 'file:///secret', 'https://pokeidle.io/?redirect=elsewhere', 'https://pokeidle.io/?ref=A&ref=B'])('rejects invalid local defaults %s', value => {
    expect(defaultGameUrl(value)).toBe(DEFAULT_GAME_URL)
  })
})
