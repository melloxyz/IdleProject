import assert from 'node:assert/strict'
import {test} from 'node:test'
import {basename,dirname,join} from 'node:path'
import {tmpdir} from 'node:os'
import {readdir,rm,realpath} from 'node:fs/promises'
import {createPrivacyVerificationProfile,privacyFailureReason,readPortableVerificationOutput} from './privacy-output.mjs'
test('Companion creates a fresh nested profile within the existing privacy allowlist',async()=>{
  const {root,profile}=await createPrivacyVerificationProfile()
  try{
    assert.match(basename(root),/^ip-iso-[A-Za-z0-9]+$/)
    assert.equal(dirname(await realpath(root)),await realpath(tmpdir()))
    assert.equal(profile,join(root,'profile'))
    assert.deepEqual(await readdir(profile),[])
  }finally{await rm(root,{recursive:true,force:true})}
})
test('failed smoke exposes only a fixed diagnostic category, never raw output',()=>{
  const secret='as2-'+'1'.repeat(48)
  assert.equal(privacyFailureReason(['', 'Error: Unsafe privacy fixture profile '+secret]),'privacy-profile')
  assert.equal(privacyFailureReason(['', 'Error: AS2 fixture: storage '+secret]),'privacy-assertion')
  assert.equal(privacyFailureReason(['', 'arbitrary '+secret]),'unclassified')
})

test('Portable requires both bounded Electron output files and preserves separate channels',async()=>{
  const {root}=await createPrivacyVerificationProfile()
  try{
    const {writeFile}=await import('node:fs/promises')
    await assert.rejects(()=>readPortableVerificationOutput(root))
    await writeFile(join(root,'as2-portable-stdout.log'),'app report\n')
    await assert.rejects(()=>readPortableVerificationOutput(root))
    await writeFile(join(root,'as2-portable-stderr.log'),'app error\n')
    assert.deepEqual(await readPortableVerificationOutput(root),['app report\n','app error\n'])
    await writeFile(join(root,'as2-portable-stdout.log'),Buffer.alloc(8*1024*1024+1))
    await assert.rejects(()=>readPortableVerificationOutput(root))
  }finally{await rm(root,{recursive:true,force:true})}
})

test('failure category preserves only known stage and assertion codes',()=>{
  const secret='as2-'+'b'.repeat(48)
  assert.equal(privacyFailureReason(['','AS2 fixture failure stage: storage-read-2\nError: AS2 fixture: state read phase indexed-db '+secret]),'privacy-assertion; stage=storage-read-2; check=state-indexed-db')
  assert.equal(privacyFailureReason(['','AS2 fixture failure stage: '+secret+'\nError: AS2 fixture: '+secret]),'privacy-assertion')
})

test('isolation diagnostics expose only a fixed verification phase',()=>{
  assert.equal(privacyFailureReason(['','Isolation verification stage: ui\nIsolation verification failed E2E: arbitrary secret']),'isolation; stage=ui')
  assert.equal(privacyFailureReason(['','Isolation verification stage: arbitrary secret\nIsolation verification failed']),'isolation')
})
