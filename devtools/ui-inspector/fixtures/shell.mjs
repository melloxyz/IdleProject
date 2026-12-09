import './lifecycle-probe.mjs'
import '../inspector.mjs'
import {registerSources} from '../source-registry.mjs'
const file='src/renderer/src/components/SyntheticFixture.tsx'
const descriptor={file,line:10,column:5,component:'SyntheticFixture',tag:'button',anchor:file+':10:5'}
registerSources([descriptor])
document.querySelector('#first').setAttribute('data-di2-source',descriptor.anchor)
document.body.dataset.actions='0'
for(const button of document.querySelectorAll('#first,#second,#wide,#native-header,#dialog-button')) {
  button.addEventListener('click',()=>document.body.dataset.actions=String(Number(document.body.dataset.actions)+1))
}
document.getElementById('open').addEventListener('click',()=>{document.getElementById('portal').hidden=false})
