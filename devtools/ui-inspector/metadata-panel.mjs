import {collectElementMetadata,collectRegionMetadata} from './metadata.mjs'
export function createMetadataPanel(host,onAdd){
  const panel=document.createElement('section')
  panel.className='di2-panel'
  panel.setAttribute('aria-label','Selected element properties')
  panel.hidden=true
  const header=document.createElement('div')
  header.className='di2-panel-header'
  const title=document.createElement('strong');title.textContent='Properties'
  const counter=document.createElement('span');counter.className='di2-counter'
  const body=document.createElement('div');body.className='di2-properties'
  function control(text,label,fn){
    const b=document.createElement('button');b.type='button';b.textContent=text;b.setAttribute('aria-label',label);b.addEventListener('click',fn);header.append(b);return b
  }
  header.append(title,counter)
  let items=[],index=0,target=null,metadata=null,options=null,open=false
  const previous=control('Prev','Previous selected element',()=>change(-1))
  const next=control('Next','Next selected element',()=>change(1))
  control('Refresh','Refresh selected element properties',()=>capture())
  const addNote=control('Add note','Annotate selected target',()=>{if(target&&metadata)onAdd?.(target)})
  panel.append(header,body);host.append(panel)
  function group(title,rows){
    const section=document.createElement('section')
    const heading=document.createElement('h3');heading.textContent=title;section.append(heading)
    const list=document.createElement('dl')
    for(const [label,value] of rows){
      const key=document.createElement('dt'),val=document.createElement('dd')
      key.textContent=label;val.textContent=value===null||value===undefined?'Unknown':String(value)
      list.append(key,val)
    }
    section.append(list);body.append(section)
  }
  function rectText(r){return r?r.width+' × '+r.height+' px @ '+r.x+', '+r.y:'Unknown'}
  function render(){
    panel.hidden=!open
    if(!open){body.replaceChildren();return}
    counter.textContent=items.length?(index+1)+' / '+items.length:'0 selected'
    previous.disabled=index<=0;next.disabled=index>=items.length-1;addNote.disabled=!metadata
    body.replaceChildren()
    if(!metadata){const p=document.createElement('p');p.textContent='Select an application element or area.';body.append(p);return}
    const m=metadata
    if(m.kind==='element'){
      const d=m.source.descriptor
      group('Source',[['Origin',m.source.provenance==='direct'?'Direct JSX':m.source.provenance==='ancestor'?'Ancestor context (not exact)':'Unknown'],['Enclosing JSX function',d?.component],['File',d?.file],['Position',d?d.line+':'+d.column:null],['Anchor',d?.anchor]])
      group('Element',[['Tag',m.tag],['Explicit role',m.role],['Relative selector',m.selector],['Selector scope',m.selectorScope]])
      group('Geometry',[['Visible',rectText(m.rect.visible)],['Raw',rectText(m.rect.raw)]])
      group('Computed styles',Object.entries(m.styles).map(([key,value])=>[key,value]))
    }else group('Area',[['Visible region',rectText(m.rect.visible)],['Source','Not applicable; geometry only']])
    const c=m.context
    group('Build & viewport',[['Viewport',c.viewport.width!==null&&c.viewport.height!==null?c.viewport.width+' × '+c.viewport.height+' CSS px':null],['Device pixel ratio',c.devicePixelRatio],['Browser zoom',c.zoom],['Locale',c.locale],['Theme',c.theme],['Version',c.build.version],['Commit',c.build.commit],['Working tree',c.build.dirty===null?null:c.build.dirty?'Dirty':'Clean']])
    const hint=document.createElement('p');hint.className='di2-hint';hint.textContent='Snapshot. Refresh for current layout and styles.';body.append(hint)
  }
  function capture(){
    target=items[index]??null;metadata=null
    if(open&&target&&options){
      try{metadata=target.kind==='element'?collectElementMetadata(target.value,options):options.regionEligible(target.value)?collectRegionMetadata(target.value,options):null}catch{/* fail closed */}
    }
    render()
  }
  function change(delta){index=Math.max(0,Math.min(items.length-1,index+delta));capture()}
  return {
    setOpen(value){open=value;capture()},
    update(selected,regions,nextOptions){
      const oldTarget=target
      const newItems=[...selected.map(value=>({kind:'element',value})),...regions.map(value=>({kind:'region',value}))]
      options=nextOptions;items=newItems
      if(!open)return
      if(!items.length&&!oldTarget){if(counter.textContent!=='0 selected')capture();return}
      const matching=oldTarget?items.findIndex(item=>item.kind===oldTarget.kind&&item.value===oldTarget.value):-1
      const oldIndex=index
      index=matching>=0?matching:Math.max(0,items.length-1)
      if(matching<0||!metadata){capture();return}
      target=items[index]
      if(oldIndex!==index||counter.textContent!==(index+1)+' / '+items.length)render()
    },
    clear(){open=false;items=[];target=null;metadata=null;options=null;index=0;render()}
  }
}
