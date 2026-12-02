import { describe, expect, it } from 'vitest'
import { win32 } from 'node:path'
import { portableDataPath, canLaunchAtStartup } from './portable'

describe('portable profile', () => {
  it('uses a stable sibling data folder for Windows portable executables', () => {
    expect(portableDataPath('win32', 'C:\\Games\\Idle')).toBe(win32.join('C:\\Games\\Idle', 'IdleProject-data'))
  })
  it('does not switch installed or non-Windows profiles', () => {
    expect(portableDataPath('win32', undefined)).toBeNull()
    expect(portableDataPath('linux', '/tmp/app')).toBeNull()
  })
  it('rejects relative or empty portable directory values', () => {
    expect(() => portableDataPath('win32', 'relative')).toThrow()
    expect(() => portableDataPath('win32', '')).toThrow()
  })
  it('prevents startup registration from the temporary portable extraction', () => {
    expect(canLaunchAtStartup(true)).toBe(false)
    expect(canLaunchAtStartup(false)).toBe(true)
  })
})
