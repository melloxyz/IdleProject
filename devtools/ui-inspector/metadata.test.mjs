import test from 'node:test'
import assert from 'node:assert/strict'
import {collectElementMetadata,collectRegionMetadata,safeBuildContext} from './metadata.mjs'
import {createSourceRegistry} from './source-registry.mjs'
const file='src/renderer/src/components/Example.tsx'
const source={file,line:10,column:4,component:'Example',tag:'div',anchor:file+':10:4'}
const registry=createSourceRegistry()
registry.register([source])
function fixture(){
  const doc={documentElement:{lang:'pt-BR',dataset:{theme:'mobbin-dark'}},defaultView:{innerWidth:1200,innerHeight:700,devicePixelRatio:1.25}}
  const parent={localName:'div',isConnected:true,ownerDocument:doc,parentElement:null,previousElementSibling:null,getAttribute:key=>key==='data-di2-source'?source.anchor:null}
  const child={localName:'button',isConnected:true,ownerDocument:doc,parentElement:parent,previousElementSibling:null,getAttribute:key=>key==='role'?'button':key==='data-di2-source'?'https://private.invalid/token':null,
    getBoundingClientRect:()=>({x:12,y:20,width:100,height:30}),value:'SECRET_INPUT',textContent:'SECRET_TEXT',innerHTML:'SECRET_HTML',id:'SECRET_ID',className:'SECRET_CLASS'}
  const options={document:doc,eligible:node=>node===parent||node===child,clip:()=>({x:12,y:20,width:80,height:30}),style:()=>({display:'flex',gap:'8px',color:'rgb(255, 255, 255)',backgroundColor:'url(https://private.invalid/token)',fontFamily:'SECRET_FONT',content:'SECRET_CSS'}),resolve:(anchor,tag)=>registry.get(anchor,tag),build:{version:'0.4.31',commit:'a'.repeat(40),dirty:true}}
  return {child,parent,options}
}
test('collect only allowlisted geometry, layout, build, ancestor provenance; no private values',()=>{
  const {child,options}=fixture()
  const result=collectElementMetadata(child,options)
  assert.equal(result.source.provenance,'ancestor')
  assert.deepEqual(result.source.descriptor,source)
  assert.equal(result.tag,'button')
  assert.equal(result.role,'button')
  assert.equal(result.selector,'div:nth-of-type(1) > button:nth-of-type(1)')
  assert.equal(result.rect.visible.width,80)
  assert.equal(result.rect.raw.width,100)
  assert.equal(result.styles.gap,'8px')
  assert.equal(result.styles.display,'flex')
  assert.equal(result.context.devicePixelRatio,1.25)
  assert.equal(result.context.zoom,null)
  assert.equal(result.context.locale,'pt-BR')
  assert.equal(result.context.theme,'mobbin-dark')
  assert.equal(result.context.build.dirty,true)
  assert(!/SECRET|private\.invalid|url\(/.test(JSON.stringify(result)))
  assert(JSON.stringify(result).length<8192)
})
test('direct source is tag-bound, stale or excluded nodes rejected, ancestor traversal stops',()=>{
  const {child,parent,options}=fixture()
  const d={...source,tag:'button',anchor:file+':11:4',line:11}
  registry.register([d])
  child.getAttribute=key=>key==='data-di2-source'?d.anchor:null
  assert.equal(collectElementMetadata(child,options).source.provenance,'direct')
  child.getAttribute=()=>null
  options.eligible=node=>node===child
  assert.equal(collectElementMetadata(child,options).source.provenance,'unknown')
  child.isConnected=false
  assert.equal(collectElementMetadata(child,options),null)
  parent.isConnected=false
  assert.equal(collectElementMetadata(parent,options),null)
})
test('bounded region metadata, invalid build and context fail closed',()=>{
  const {options}=fixture()
  options.document.documentElement.lang='https://private.invalid'
  options.document.documentElement.dataset.theme='SECRET_THEME'
  options.build={version:'SECRET',commit:'SECRET',dirty:'SECRET'}
  const result=collectRegionMetadata({x:1,y:2,width:40,height:50},options)
  assert.equal(result.kind,'region')
  assert.equal(result.context.locale,null)
  assert.equal(result.context.theme,null)
  assert.deepEqual(result.context.build,{version:null,commit:null,dirty:null})
  assert.equal(collectRegionMetadata({x:0,y:0,width:Infinity,height:30},options),null)
  assert.deepEqual(safeBuildContext(null),{version:null,commit:null,dirty:null})
})
