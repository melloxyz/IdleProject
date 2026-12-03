import { describe, expect, it } from 'vitest'
import { validateExtensionCommand, parseStaticPanel } from './center'
const id = 'example.reader', digest = 'a'.repeat(64), accountId = 'a0b1c2d3-e4f5-4678-9abc-0123456789ab'
describe('EE5 extension center boundary', () => {
  it('accepts only exact command shapes', () => {
    for (const command of [{ kind: 'list' }, { kind: 'pick' }, { kind: 'remove', id, digest }, { kind: 'enable', id, digest, accountId }, { kind: 'disable', id, digest, accountId }]) expect(validateExtensionCommand(command)).toBe(true)
    for (const command of [null, [], { kind: 'pick', path: 'secret' }, { kind: 'enable', id, digest, accountId, permissions: ['game.state.read'] }, { kind: 'remove', id: '../x', digest }, { kind: 'remove', id, digest: digest + '\n' }, { kind: 'disable', id, digest, accountId: 'fake' }, { kind: 'read', id }]) expect(validateExtensionCommand(command)).toBe(false)
  })
  it('accepts bounded plain text only and rejects executable or ambiguous panel schemas', () => {
    expect(parseStaticPanel('{"title":"Example","text":"Hello"}')).toEqual({ title: 'Example', text: 'Hello' })
    for (const raw of ['{"title":"x","text":"y","html":"<script>"}', '{"title":"x","title":"y","text":"z"}', '{"title":"x","text":1}', JSON.stringify({title:'x',text:'a'.repeat(2001)}), '{"title":"x","text":"\\u202e"}']) expect(parseStaticPanel(raw)).toBeNull()
  })
})
