import { describe, expect, it } from 'vitest'
import { classifyWorkspaceCrypto } from './workspaceCryptoEvidence'

describe('workspace crypto evidence',()=>{
  it('does not mistake async availability for Linux keyring protection',()=>{
    expect(classifyWorkspaceCrypto('linux',true,'basic_text')).toEqual({available:true,legacyBackend:'basic_text',assurance:'unverified'})
    expect(classifyWorkspaceCrypto('linux',true,'gnome_libsecret').assurance).toBe('unverified')
    expect(classifyWorkspaceCrypto('linux',true,'unknown').assurance).toBe('unverified')
  })
  it('distinguishes unavailable from platform-reported availability and never exposes arbitrary values',()=>{
    expect(classifyWorkspaceCrypto('win32',true,undefined)).toEqual({available:true,legacyBackend:'not-applicable',assurance:'platform-available'})
    expect(classifyWorkspaceCrypto('linux',false,'unknown').assurance).toBe('unavailable')
    expect(classifyWorkspaceCrypto('linux',true,'synthetic-private-value').legacyBackend).toBe('unknown')
  })
})
