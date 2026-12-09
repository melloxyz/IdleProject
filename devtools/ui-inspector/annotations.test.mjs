import test from 'node:test'
import assert from 'node:assert/strict'
import {collectRegionMetadata} from './metadata.mjs'
import {createNotes,readSession,serializeSession,markdownSession,compactMarkdownSession,limits} from './annotations.mjs'
const target=collectRegionMetadata({x:12,y:20,width:80,height:30},{document:{documentElement:{lang:'pt-BR',dataset:{theme:'mobbin-dark'}},defaultView:{innerWidth:1200,innerHeight:700,devicePixelRatio:1}},build:{version:'0.4.31',commit:'a'.repeat(40),dirty:false}})
test('numbered immutable notes, edit/delete/undo preserve identity and snapshots',()=>{
  const model=createNotes()
  const first=model.add({title:'Button',note:'Change spacing',targets:[target]})
  assert.equal(first.number,1)
  assert(Object.isFrozen(first.targets[0]))
  model.edit(first.id,{title:'Revised',note:'Change height'})
  assert.equal(model.session().notes[0].title,'Revised')
  model.remove(first.id)
  assert.equal(model.session().notes.length,0)
  assert(model.undo())
  assert.equal(model.session().notes[0].id,first.id)
  assert.equal(model.add({title:'Area',note:'Other',targets:[target]}).number,2)
  model.clear()
  assert.equal(model.session().notes.length,0)
  assert(model.undo())
  assert.equal(model.session().notes.length,2)
})
test('strict import rejects unknown keys, malicious metadata and invalid bytes',()=>{
  const model=createNotes()
  model.add({title:'Example',note:'Change',targets:[target]})
  const bytes=serializeSession(model.session())
  assert.deepEqual(readSession(bytes),model.session())
  for(const mutate of [
    s=>s.schema='unknown',s=>s.notes[0].targets[0].url='https://secret.invalid',
    s=>s.notes[0].targets[0].context.build.commit='C:/private',
    s=>s.notes[0].targets[0].rect.visible.width=-1,
    s=>s.notes[0].targets[0].context.theme='SECRET',
    s=>Object.defineProperty(s.notes[0],'__proto__',{value:{bad:true},enumerable:true}),
    s=>s.notes[0].note='bad\u202e',s=>s.notes[0].targets[0].context.zoom=2
  ]){const s=JSON.parse(bytes);mutate(s);assert.throws(()=>readSession(JSON.stringify(s)))}
  assert.throws(()=>readSession('x'.repeat(limits.bytes+1)))
  assert.throws(()=>readSession(bytes.slice(0,-1)))
  assert.throws(()=>readSession(new Uint8Array([0xff])))
})
test('bounded notes and reviewed serialization preserve literal user text',()=>{
  const model=createNotes()
  assert.throws(()=>model.add({title:'x'.repeat(121),note:'ok',targets:[target]}))
  assert.throws(()=>model.add({title:'',note:'',targets:[target]}))
  assert.throws(()=>model.add({title:'',note:'ok',targets:Array(9).fill(target)}))
  const note='abc\n```\n<script>literal</script>\nhttps://example.invalid'
  model.add({title:'Review',note,targets:[target]})
  const json=serializeSession(model.session()),md=markdownSession(model.session())
  assert.equal(readSession(json).notes[0].note,note)
  assert(md.includes(note))
  assert(md.includes('````text'))
  assert(md.includes('historical'))
  const copy=createNotes(readSession(json))
  assert.equal(copy.session().notes[0].note,note)
})

test('annotation count, monotonic numbering and strict metadata fields',()=>{
  const model=createNotes()
  const first=model.add({title:'',note:'First',targets:[target]})
  model.undo()
  assert.equal(model.add({title:'',note:'Second',targets:[target]}).number,first.number+1)
  for(let i=1;i<limits.notes;i++)model.add({title:'',note:'Bounded',targets:[target]})
  assert.equal(model.session().notes.length,limits.notes)
  assert.throws(()=>model.add({title:'',note:'Too many',targets:[target]}))
  const original=serializeSession(model.session())
  assert.throws(()=>readSession(original.replace('"notes":','"extra":true,"notes":')))
  const session=JSON.parse(original)
  session.notes[1].id=session.notes[0].id
  assert.throws(()=>readSession(JSON.stringify(session)))
  assert.throws(()=>readSession(JSON.stringify({schema:'idleproject-ui-inspector/v1',nextNumber:1,notes:[],constructor:{prototype:{polluted:true}}})))
  assert.equal({}.polluted,undefined)
})

test('compact Markdown preserves locator and build but omits verbose metadata',()=>{
  const model=createNotes()
  model.add({title:'',note:'Improve spacing',targets:[target]})
  const compact=compactMarkdownSession(model.session())
  assert(compact.includes('Annotation #1'))
  assert(compact.includes('Improve spacing'))
  assert(compact.includes('Area'))
  assert(compact.includes('x=12, y=20, 80 x 30'))
  assert(compact.includes('0.4.31'))
  assert(compact.includes('a'.repeat(40)))
  assert(!compact.includes('"styles"'))
  assert(compact.length<markdownSession(model.session()).length)
})
