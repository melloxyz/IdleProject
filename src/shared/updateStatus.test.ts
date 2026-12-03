import { describe, expect, it } from 'vitest'
import { updateActions, type UpdateStatus } from './updateStatus'

const details = { version: '0.2.0', notes: 'Fixed workspace.' }
describe('update action contract', () => {
  it.each(['idle', 'current'] as const)('allows check from %s', phase => {
    expect(updateActions({ phase })).toEqual(['check'])
  })
  it.each<UpdateStatus>([{ phase: 'disabled', reason: 'manual-package' }, { phase: 'checking' }, { phase: 'cancelling', ...details }, { phase: 'installing', ...details }])('blocks actions during disabled/busy phase $phase', status => {
    expect(updateActions(status)).toEqual([])
  })
  it('allows only cancellation during download', () => {
    expect(updateActions({ phase: 'downloading', ...details, percent: 30 })).toEqual(['cancel'])
  })
  it('allows only download or defer before bytes are ready', () => {
    expect(updateActions({ phase: 'available', ...details })).toEqual(['download', 'later'])
  })
  it('allows only apply or defer after download', () => {
    expect(updateActions({ phase: 'ready', ...details })).toEqual(['apply', 'later'])
  })
  it('retains the proper next step when deferred', () => {
    expect(updateActions({ phase: 'later', ...details, downloaded: true })).toEqual(['apply'])
    expect(updateActions({ phase: 'later', ...details, downloaded: false })).toEqual(['download'])
  })
  it('requires explicit retry from errors', () => {
    expect(updateActions({ phase: 'error', retry: 'apply' })).toEqual(['retry', 'check'])
  })
})
