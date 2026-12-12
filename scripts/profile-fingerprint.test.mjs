import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,mkdir,writeFile,rm,symlink} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {profileFingerprint} from './profile-fingerprint.mjs'
test('profile snapshot verifies exact relative paths and file bytes',async()=>{
 const root=await mkdtemp(join(tmpdir(),'ip-as4-profile-fingerprint-'))
 try{
  const a=join(root,'a'),b=join(root,'b')
  for(const p of [a,b]){await mkdir(p);await mkdir(join(p,'nested'));await writeFile(join(p,'nested','data'),'fixture')}
  assert.equal(await profileFingerprint(a),await profileFingerprint(b))
  await writeFile(join(b,'nested','data'),'changed')
  assert.notEqual(await profileFingerprint(a),await profileFingerprint(b))
  await writeFile(join(b,'nested','data'),'fixture');await mkdir(join(b,'empty'))
  assert.notEqual(await profileFingerprint(a),await profileFingerprint(b))
  await symlink(a,join(b,'outside'),process.platform==='win32'?'junction':'dir')
  try{await assert.rejects(profileFingerprint(b),/Unsupported profile entry/)}
  finally{await rm(join(b,'outside'),{force:true})}
 }finally{await rm(root,{recursive:true,force:true})}
})
