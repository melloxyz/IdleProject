import '../inspector.mjs'
document.body.dataset.actions='0'
for(const button of document.querySelectorAll('#first,#second,#wide,#native-header,#dialog-button')) {
  button.addEventListener('click',()=>document.body.dataset.actions=String(Number(document.body.dataset.actions)+1))
}
document.getElementById('open').addEventListener('click',()=>{document.getElementById('portal').hidden=false})
