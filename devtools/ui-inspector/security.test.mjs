import test from 'node:test'
import assert from 'node:assert/strict'
import {collectElementMetadata,validateMetadata} from './metadata.mjs'
import {createNotes,readSession,serializeSession,compactMarkdownSession,markdownSession} from './annotations.mjs'
import {launchEnvironment,assertFreshProfile,inspectorAllowed} from './launch-policy.mjs'
import {mkdtempSync,mkdirSync,rmSync,symlinkSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'

test('DI4 automatic metadata never reads private DOM or storage fields',()=>{
  const forbidden=()=>{throw Error('Private getter must not be accessed')}
  const doc={documentElement:{lang:'en',dataset:{theme:'mobbin-light'}},defaultView:{innerWidth:1024,innerHeight:768,devicePixelRatio:1}}
  for(const k of ['cookie','URL','location','referrer'])Object.defineProperty(doc,k,{get:forbidden})
  for(const k of ['localStorage','sessionStorage','indexedDB','location'])Object.defineProperty(doc.defaultView,k,{get:forbidden})
  const node={ownerDocument:doc,isConnected:true,localName:'input',parentElement:null,previousElementSibling:null,
    getAttribute(k){assert(['role','data-di2-source'].includes(k),'unexpected attribute read');return null},
    getBoundingClientRect:()=>({x:10,y:10,width:200,height:24})}
  for(const k of ['value','textContent','innerHTML','outerHTML','id','className','attributes','dataset','name','href','src','type','defaultValue'])Object.defineProperty(node,k,{get:forbidden})
  const style={display:'block',fontSize:'12px',color:'rgb(0, 0, 0)'}
  for(const k of ['content','fontFamily','backgroundImage','cursor','cssText'])Object.defineProperty(style,k,{get:forbidden})
  for(const locale of ['en','pt-BR','es','zh-Hans']){
    doc.documentElement.lang=locale
    const t=collectElementMetadata(node,{document:doc,eligible:()=>true,clip:()=>({x:10,y:10,width:200,height:24}),style:()=>style})
    assert(validateMetadata(t))
    assert.equal(t.context.locale,locale)
    assert.equal(t.tag,'input')
    assert.equal(t.source.provenance,'unknown')
    const model=createNotes()
    model.add({title:'Synthetic control',note:'Change spacing',targets:[t]})
    for(const payload of [serializeSession(model.session()),compactMarkdownSession(model.session()),markdownSession(model.session())]){
      assert(!/password|cookie|token|localStorage|sessionStorage|innerHTML|outerHTML|private\.invalid/.test(payload))
    }
    assert.deepEqual(readSession(serializeSession(model.session())),model.session())
  }
})

test('DI4 rejects inherited mixed-case debug and unsafe launch modes',()=>{
  const env=launchEnvironment({
    Path:'synthetic',eLeCtRoN_rUn_As_NoDe:'1',electron_cli_args:'["--inspect"]',
    node_options:'--inspect',remote_debugging_port:'9222',v8_inspector_brk_port:'9229',
    no_sandbox:'1',node_env:'production',node_env_electron_vite:'production',
    idleproject_verify_result:'1',idleproject_di1_fixture:'1',idleproject_ui_inspector:'0',
    portable_executable_dir:'ordinary'
  },'fresh')
  assert.deepEqual(env,{Path:'synthetic',IDLEPROJECT_UI_INSPECTOR:'1',PORTABLE_EXECUTABLE_DIR:'fresh'})
  for(const args of [['preview','development','1'],['build','production','1'],['serve','test','1'],['serve','development',true],['serve','development','true']])assert.equal(inspectorAllowed(...args),false)
})

test('DI4 profile refuses nested, linked and relative directories',()=>{
  const root=mkdtempSync(join(tmpdir(),'di4-profile-fixture-'))
  const nested=join(root,'idleproject-di1-ABC123')
  const fresh=mkdtempSync(join(tmpdir(),'idleproject-di1-'))
  const linked=join(root,'idleproject-di1-DEF456')
  try{
    mkdirSync(nested)
    assert.throws(()=>assertFreshProfile(nested))
    assert.throws(()=>assertFreshProfile('idleproject-di1-ABC123'))
    assert.throws(()=>assertFreshProfile(join(root,'idleproject-di1-MISSING')))
    symlinkSync(fresh,linked,process.platform==='win32'?'junction':'dir')
    assert.throws(()=>assertFreshProfile(linked))
    assert.doesNotThrow(()=>assertFreshProfile(fresh))
  }finally{
    rmSync(root,{recursive:true,force:true})
    rmSync(fresh,{recursive:true,force:true})
  }
})
