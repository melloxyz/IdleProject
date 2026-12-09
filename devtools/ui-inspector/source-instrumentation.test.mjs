import test from 'node:test'
import assert from 'node:assert/strict'
import ts from 'typescript'
import {execFileSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {stageEdits} from './launch-policy.mjs'
import { instrumentSource, sourceFile } from './source-instrumentation.mjs'
import { createSourceRegistry } from './source-registry.mjs'
const file='src/renderer/src/components/Example.tsx'
test('original JSX coordinates, named component and intrinsic-only mapping',()=>{
  const src='export function Example(){\n return <section><Button><span/> </Button><svg><rect/></svg><iframe /></section>\n}'
  const result=instrumentSource(src,file)
  assert.deepEqual(result.descriptors.map(x=>x.tag),['section','span','svg','rect'])
  for(const d of result.descriptors){
    assert.equal(d.file,file)
    assert.equal(d.line,2)
    assert.equal(src.split('\n')[d.line-1].slice(d.column-1,d.column+d.tag.length),'<'+d.tag)
    assert.equal(d.component,'Example')
    assert(result.code.includes(d.anchor))
  }
  assert(!result.code.includes('<Button data-di2-source'))
  assert(!result.code.includes('<iframe data-di2-source'))
  assert.equal(result.map.version,3)
  assert(result.map.mappings.length>0)
})
test('spreads, multiline, repeated nodes, unknown component and collision',()=>{
  const src='const Example=()=> <div {...props}>\n{items.map(x=><span key={x.id}/>)}<span/><Custom/><my-widget/>\n</div>'
  const result=instrumentSource(src,file)
  assert.equal(result.descriptors.length,3)
  assert.equal(result.descriptors[0].component,'Example')
  assert.equal(result.descriptors[1].component,null)
  assert.notEqual(result.descriptors[1].anchor,result.descriptors[2].anchor)
  assert.match(result.code,/\{\.\.\.props\} data-di2-source=/)
  assert.throws(()=>instrumentSource('<div data-di2-source="x"/>',file))
  assert.throws(()=>instrumentSource('<div>',file))
})
test('source path refuses outside root, traversal, queries and unsupported files',()=>{
  for(const x of ['../src/renderer/src/A.tsx','src/renderer/src/../A.tsx','C:/Users/a.tsx','src/main/A.tsx','src/renderer/src/A.tsx?raw','src/renderer/src/A.ts','src/renderer/src/node_modules/A.tsx'])assert.equal(sourceFile(x),false,x)
  assert.equal(sourceFile(file),true)
})
test('registry admits only static descriptors; conflicting markers fail closed',()=>{
  const registry=createSourceRegistry()
  const [d]=instrumentSource('function Example(){return <button/>}',file).descriptors
  registry.register([d])
  assert.deepEqual(registry.get(d.anchor,'button'),d)
  assert.equal(registry.get(d.anchor,'div'),null)
  assert.equal(registry.get('https://example.invalid/private','button'),null)
  registry.register([{...d,component:'Different'}])
  assert.equal(registry.get(d.anchor,'button'),null)
  registry.register([{...d,file:'C:/private.tsx'}])
  assert.equal(registry.get(d.anchor,'button'),null)
})

test('all tracked renderer TSX files retain valid syntax and original coordinates',()=>{
  const files=execFileSync('git',['ls-files','src/renderer/src'],{encoding:'utf8',timeout:5000}).trim().split(/\r?\n/).filter(p=>p.endsWith('.tsx'))
  assert(files.length>0)
  let count=0
  for(const file of files){
    const src=readFileSync(file,'utf8')
    const output=instrumentSource(src,file,{edits:file.endsWith('/Stage.tsx')?stageEdits(src):[]})
    const parsed=ts.createSourceFile(file,output.code,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX)
    assert.equal(parsed.parseDiagnostics.length,0,file)
    const lines=src.split(/\r?\n/)
    for(const d of output.descriptors)assert.equal(lines[d.line-1].slice(d.column-1,d.column+d.tag.length),'<'+d.tag,file)
    count+=output.descriptors.length
  }
  assert(count>0)
})
