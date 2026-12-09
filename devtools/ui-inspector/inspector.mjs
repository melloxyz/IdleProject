// DI1-DI3: own shell selection, safe metadata and reviewed annotations. No game access or privileged bridge.
import { rect, areaBetween, canSelectRect, updateSelection } from './selection.mjs'
import './inspector.css'
import {createMetadataPanel} from './metadata-panel.mjs'
import {createNotesPanel} from './notes-panel.mjs'
import {collectElementMetadata,collectRegionMetadata,matchesElementSnapshot} from './metadata.mjs'

const toolSelector='[data-di1-tool]'
const foreignSelector='iframe,webview,object,embed'
const blockedSelector=toolSelector+','+foreignSelector
const viewport=()=>rect(0,0,window.innerWidth,window.innerHeight)
function box(element) {
  const b=element.getBoundingClientRect()
  return rect(b.x,b.y,b.width,b.height)
}
function clippedBox(element) {
  const b=box(element),v=viewport()
  if(!b||!v) return null
  let x=Math.max(0,b.x),y=Math.max(0,b.y)
  let right=Math.min(v.width,b.x+b.width),bottom=Math.min(v.height,b.y+b.height)
  for(let ancestor=element.parentElement;ancestor;ancestor=ancestor.parentElement) {
    const style=getComputedStyle(ancestor)
    if(style.visibility==='hidden'||style.visibility==='collapse'||style.display==='none'||Number(style.opacity)===0) return null
    if(style.display==='contents'||style.display==='inline') continue
    const clipX=style.overflowX!=='visible',clipY=style.overflowY!=='visible'
    if(!clipX&&!clipY) continue
    const bounds=ancestor.getBoundingClientRect()
    if(clipX) {x=Math.max(x,bounds.left);right=Math.min(right,bounds.right)}
    if(clipY) {y=Math.max(y,bounds.top);bottom=Math.min(bottom,bounds.bottom)}
  }
  return rect(x,y,right-x,bottom-y)
}
function exclusions() {
  const stages=document.querySelectorAll('[data-di1-stage]')
  if(stages.length!==1) return null
  const holes=[]
  for(const frame of stages[0].querySelectorAll('[data-di1-native-frame]')) {
    const header=frame.querySelector(':scope > [data-di1-stage-header]')
    if(!header) return null
    const f=box(frame),h=box(header)
    if(!f||!h) return null
    const bottom=Math.min(f.y+f.height,h.y+h.height)
    if(bottom<f.y+f.height) holes.push(rect(f.x,bottom,f.width,f.y+f.height-bottom))
  }
  for(const frame of document.querySelectorAll(foreignSelector)) {
    const b=clippedBox(frame)
    if(b) holes.push(b)
  }
  return holes
}
function candidate(element,holes=exclusions()) {
  if(!(element instanceof Element)||element.ownerDocument!==document||!element.isConnected||
    element===document.body||element===document.documentElement||element.id==='root'||
    element.closest(blockedSelector)||element.querySelector(foreignSelector)) return null
  const style=getComputedStyle(element)
  if(style.display==='none'||style.visibility!=='visible'||Number(style.opacity)===0)return null
  const b=clippedBox(element)
  // A direct shell hit inside a rendered dialog/menu may overlap a dormant native view.
  // Never apply this exception to a drag region or a non-portal ancestor.
  const portal=element.closest('[role="dialog"],[role="alertdialog"],[role="menu"],[role="listbox"]')
  if(portal&&!element.querySelector('[data-di1-native-frame]')&&holes!==null) return b
  return canSelectRect(b,holes)?b:null
}

function visibleWrapper(element){
  if(element.closest(blockedSelector))return false
  const style=getComputedStyle(element)
  return style.display!=='none'&&style.visibility==='visible'&&Number(style.opacity)!==0
}
function ownChildren(element,holes){
  const result=[]
  let budget=256
  function visit(parent,depth){
    if(depth>8)return
    for(const child of parent.children){
      if(--budget<0)return
      if(!visibleWrapper(child))continue
      if(candidate(child,holes))result.push(child)
      else if(getComputedStyle(child).display==='contents')visit(child,depth+1)
    }
  }
  visit(element,0)
  return result
}
function ownParent(element,holes){
  let depth=0
  for(let parent=element.parentElement;parent&&depth++<16;parent=parent.parentElement){
    if(candidate(parent,holes))return parent
    if(!visibleWrapper(parent)||getComputedStyle(parent).display!=='contents')break
  }
  return null
}
function preciseHit(x,y){
  const holes=exclusions(),top=document.elementFromPoint(x,y)
  if(!candidate(top,holes))return null
  let budget=160
  // Stay inside the real hit target. Never inspect elements behind it or a game view.
  // Passive decorations and boxless wrappers may not participate in browser hit testing.
  function descend(parent,depth){
    if(depth>8)return null
    for(let i=parent.children.length-1;i>=0;i--){
      if(--budget<0)return null
      const child=parent.children[i]
      if(!visibleWrapper(child))continue
      const style=getComputedStyle(child)
      if(style.display==='contents'){
        const nested=descend(child,depth+1)
        if(nested)return nested
        continue
      }
      if(style.pointerEvents!=='none')continue
      const b=candidate(child,holes)
      if(!b||x<b.x||y<b.y||x>=b.x+b.width||y>=b.y+b.height)continue
      return descend(child,depth+1)??child
    }
    return null
  }
  return descend(top,0)??top
}

function mount() {
  const host=document.createElement('div')
  host.dataset.di1Tool=''
  host.className='di1-host'
  const bar=document.createElement('div')
  bar.className='di1-toolbar'
  bar.setAttribute('role','toolbar')
  bar.setAttribute('aria-label','Developer UI Inspector')
  const overlay=document.createElement('div')
  overlay.className='di1-overlay'
  overlay.setAttribute('aria-hidden','true')
  const dock=document.createElement('div')
  dock.className='di1-dock di1-compact'
  dock.dataset.corner='bottom-right'
  const header=document.createElement('div')
  header.className='di1-header'
  const controls=document.createElement('div')
  controls.className='di1-controls'
  const modes=document.createElement('div')
  modes.className='di1-control-row'
  const navigation=document.createElement('div')
  navigation.className='di1-control-row'
  const childRow=document.createElement('div')
  childRow.className='di1-child-row'
  controls.append(modes,navigation,childRow)
  bar.append(header,controls)
  dock.append(bar)
  host.append(overlay,dock)
  const properties=createMetadataPanel(dock,target=>{detailsOpen=false;properties.setOpen(false);notes.begin([target])})
  const notes=createNotesPanel(dock,{capture:captureTarget,changed:()=>schedule()})
  let detailsOpen=false,expanded=false,preferredCorner=0,childOptions=[],lastFit='',autoNote=true,autoTarget=null,autoPending=null,focusNote=false
  const corners=['bottom-right','bottom-left','top-right','top-left']
  document.body.append(host)
  const status=document.createElement('span')
  status.className='di1-status'
  status.setAttribute('role','status')
  const name=document.createElement('strong')
  name.className='di1-name'
  name.textContent='Inspector'
  const noteCount=document.createElement('span')
  noteCount.className='di3-count';noteCount.hidden=true
  header.append(name,status,noteCount)
  let initiatingFocus=null,pressed=null,tailGuard=null,active=false,mode='single',selected=[],regions=[],hover=null,drag=null,dragRect=null,raf=0,controller=null,previousFocus=null
  const btn=(label,fn,group= modes,accessibleLabel=label)=>{
    const el=document.createElement('button')
    el.type='button'
    el.textContent=label
    el.setAttribute('aria-label',accessibleLabel)
    el.addEventListener('click',fn)
    group.append(el)
    return el
  }
  const toggle=btn('Select',()=>active?stop():start(),header,'Toggle selection')
  toggle.setAttribute('aria-pressed','false')
  toggle.setAttribute('aria-keyshortcuts','Control+Shift+U')
  toggle.title='Ctrl+Shift+U'
  const expand=btn('Expand',()=>{setExpanded(dock.classList.contains('di1-auto-compact')||!expanded);schedule()},header,'Expand inspector')
  expand.setAttribute('aria-expanded','false')
  bar.addEventListener('pointerdown',()=>{if(!active) initiatingFocus=document.activeElement},true)
  const elementMode=btn('Element',()=>{mode='single';if(!active)start();drag=null;dragRect=null;schedule()})
  const multi=btn('Multi',()=>setMode('multi'))
  const area=btn('Area',()=>setMode('area'))
  btn('Clear',()=>{selected=[];regions=[];schedule()})
  const details=btn('Details',()=>{
    if(!active)return
    detailsOpen=!detailsOpen
    if(detailsOpen)notes.setOpen(false)
    properties.setOpen(detailsOpen)
    schedule()
  })
  details.setAttribute('aria-pressed','false')
  const notesButton=btn('Notes',()=>{if(!notes.isOpen()){detailsOpen=false;properties.setOpen(false)}notes.setOpen(!notes.isOpen());schedule()})
  notesButton.setAttribute('aria-pressed','false')
  const autoButton=btn('Auto note',()=>{autoNote=!autoNote;autoTarget=null;autoPending=null;schedule()})
  autoButton.title='Open an annotation editor on a completed single selection; turn off for inspection only'
  autoButton.setAttribute('aria-pressed','true')
  const previous=btn('Prev sibling',()=>navigate('previous'),navigation,'Previous sibling')
  const parent=btn('Parent',()=>navigate('parent'),navigation)
  const child=btn('Child',()=>navigate('child'),navigation)
  const next=btn('Next sibling',()=>navigate('next'),navigation)
  btn('Move',()=>{preferredCorner=(preferredCorner+1)%corners.length;schedule()},header,'Move inspector to another corner')
  const childLabel=document.createElement('label')
  childLabel.textContent='Children'
  childLabel.htmlFor='di1-children'
  const childPicker=document.createElement('select')
  childPicker.id='di1-children'
  childPicker.setAttribute('aria-label','Select a specific child element')
  childRow.append(childLabel,childPicker,autoButton)
  childPicker.addEventListener('change',()=>{
    const index=Number(childPicker.value)-1
    const target=childOptions[index],last=selected.at(-1),holes=exclusions()
    if(active&&last&&target&&ownChildren(last,holes).includes(target)&&candidate(target,holes)){
      selected=updateSelection(selected,target,false);hover=null;schedule()
    }
    childPicker.value='0'
  })
  function setExpanded(value){
    expanded=value
    lastFit=''
    dock.classList.toggle('di1-compact',!value)
    expand.textContent=value?'Collapse':'Expand'
    expand.setAttribute('aria-expanded',String(value))
    expand.setAttribute('aria-label',value?'Collapse inspector':'Expand inspector')
  }
  function fitDock(holes){
    // Native views paint above the shell; never change their z-order or bounds.
    const signature=()=>JSON.stringify([preferredCorner,expanded,detailsOpen,innerWidth,innerHeight,holes,dock.offsetWidth,dock.offsetHeight])
    if(signature()===lastFit)return
    const order=[preferredCorner,...corners.map((_,i)=>i).filter(i=>i!==preferredCorner)]
    function corner(i){if(dock.dataset.corner!==corners[i])dock.dataset.corner=corners[i]}
    function place(){
      for(const i of order){
        corner(i)
        if(canSelectRect(box(dock),holes))return true
      }
      return false
    }
    dock.classList.remove('di1-auto-compact')
    if(holes===null){
      // Before Stage mounts, retain the requested corner. Selection remains fail-closed.
      corner(preferredCorner)
      if(expanded)dock.classList.add('di1-auto-compact')
    }else if(!place()){
      dock.classList.add('di1-auto-compact')
      place()
    }
    const visibleExpanded=expanded&&!dock.classList.contains('di1-auto-compact')
    expand.textContent=visibleExpanded?'Collapse':'Expand'
    expand.setAttribute('aria-expanded',String(visibleExpanded))
    expand.setAttribute('aria-label',visibleExpanded?'Collapse inspector':'Expand inspector')
    expand.title=dock.classList.contains('di1-auto-compact')?'Expanded panel would overlap a native game view. Move to a free corner or use the app shell.':''
    lastFit=signature()
  }
  function updateNavigation(holes){
    const last=selected.at(-1)
    const children=last?ownChildren(last,holes).slice(0,64):[]
    const ancestor=last?ownParent(last,holes):null
    const siblings=ancestor?ownChildren(ancestor,holes):[]
    const position=siblings.indexOf(last)
    parent.disabled=!active||!ancestor
    child.disabled=!active||!children.length
    previous.disabled=!active||position<=0
    next.disabled=!active||position<0||position>=siblings.length-1
    childPicker.disabled=!active||!children.length
    if(childOptions.length!==children.length||childOptions.some((node,i)=>node!==children[i])||!childPicker.options.length){
      childOptions=children
      const placeholder=document.createElement('option')
      placeholder.value='0';placeholder.textContent=children.length?'Choose a child ('+children.length+')':'No visible children'
      childPicker.replaceChildren(placeholder)
      children.forEach((node,i)=>{
        const option=document.createElement('option')
        option.value=String(i+1)
        const tag=/^[a-zA-Z][a-zA-Z0-9-]{0,31}$/.test(node.localName)?node.localName:'element'
        option.textContent=(i+1)+'. <'+tag+'>'
        childPicker.append(option)
      })
    }
  }
  function setMode(value) {
    mode=mode===value?'single':value
    if(!active) start()
    drag=null;dragRect=null;schedule()
  }
  function draw(b,kind,element=null,index=null) {
    if(!b)return
    const outline=document.createElement('div')
    outline.className='di1-outline di1-'+kind
    Object.assign(outline.style,{left:b.x+'px',top:b.y+'px',width:b.width+'px',height:b.height+'px'})
    if(kind!=='blocked'){
      const label=document.createElement('span')
      label.className='di1-outline-label'
      const tag=element&&/^[a-zA-Z][a-zA-Z0-9-]{0,31}$/.test(element.localName)?element.localName:'area'
      label.textContent=(index===null?'':index+'. ')+tag+' · '+Math.round(b.width)+' × '+Math.round(b.height)
      if(b.y<22)label.classList.add('di1-label-below')
      outline.append(label)
    }
    overlay.append(outline)
  }
  function metadataOptions(holes){
    return {document,eligible:node=>candidate(node,holes)!==null,clip:node=>candidate(node,holes),
      style:node=>getComputedStyle(node),regionEligible:region=>canSelectRect(region,holes),build:import.meta.env.IDLEPROJECT_DI2_BUILD}
  }
  function captureTarget(item){
    if(!active||!item.value)return null
    const holes=exclusions(),options=metadataOptions(holes)
    if(item.kind==='element')return collectElementMetadata(item.value,options)
    if(item.kind==='region'&&canSelectRect(item.value,holes)&&item.value.x>=0&&item.value.y>=0&&item.value.x+item.value.width<=innerWidth&&item.value.y+item.value.height<=innerHeight)
      return collectRegionMetadata(item.value,options)
    return null
  }
  function render() {
    raf=0
    overlay.replaceChildren()
    const holes=exclusions()
    selected=selected.filter(element=>candidate(element,holes)!==null)
    regions=regions.filter(region=>canSelectRect(region,holes))
    if(active){
      selected.forEach((element,i)=>draw(candidate(element,holes),'selected',element,i+1))
      regions.forEach((region,i)=>draw(region,'selected',null,selected.length+i+1))
      if(hover&&!selected.includes(hover))draw(candidate(hover,holes),'hover',hover)
      if(dragRect)draw(dragRect,canSelectRect(dragRect,holes)?'hover':'blocked')
    }
    notes.updateSelection(active?[...selected.map(value=>({kind:'element',value})),...regions.map(value=>({kind:'region',value}))]:[])
    if(active){
      const pins=notes.pins((kind,value,snapshot)=>{
        if(kind==='element'){
          if(!matchesElementSnapshot(value,snapshot))return null
          const bounds=candidate(value,holes)
          return canSelectRect(bounds,holes)?bounds:null
        }
        if(kind==='region'&&snapshot.context.viewport.width===innerWidth&&snapshot.context.viewport.height===innerHeight&&canSelectRect(value,holes))return value
        return null
      })
      for(const pin of pins){
        const b=rect(Math.min(pin.rect.x,innerWidth-18),Math.min(pin.rect.y,innerHeight-18),18,18)
        if(!canSelectRect(b,holes))continue
        const badge=document.createElement('span');badge.className='di3-pin';badge.textContent=String(pin.number)
        Object.assign(badge.style,{left:b.x+'px',top:b.y+'px'})
        overlay.append(badge)
      }
    }
    const n=notes.count(),countLabel=n+' notes'
    noteCount.hidden=!n
    if(noteCount.textContent!==countLabel)noteCount.textContent=countLabel
    notesButton.setAttribute('aria-pressed',String(notes.isOpen()))
    autoButton.setAttribute('aria-pressed',String(autoNote))
    const count=selected.length+regions.length
    const label=active?mode+' | '+count+' selected':'Off'
    if(status.textContent!==label)status.textContent=label
    dock.classList.toggle('di1-active',active)
    toggle.setAttribute('aria-pressed',String(active))
    elementMode.setAttribute('aria-pressed',String(active&&mode==='single'))
    multi.setAttribute('aria-pressed',String(active&&mode==='multi'))
    area.setAttribute('aria-pressed',String(active&&mode==='area'))
    updateNavigation(holes)
    details.disabled=!active
    details.setAttribute('aria-pressed',String(active&&detailsOpen))
    if(active){
      properties.update(selected,regions,metadataOptions(holes))
    }else{detailsOpen=false;properties.clear()}
    fitDock(holes)
    if(focusNote&&!dock.classList.contains('di1-auto-compact')&&expanded){
      focusNote=false;notes.focusEditor()
    }
  }
  function queueAnnotation(item){
    if(!active||!autoNote||!notes.canAutoOpen())return
    autoPending=item
    // Wait for the completed gesture before changing the hit-test layout.
    setTimeout(()=>{
      if(autoPending!==item)return
      autoPending=null
      if(!active||!autoNote||!notes.canAutoOpen())return
      if(item.kind==='element'?!selected.includes(item.value):!regions.includes(item.value))return
      if(!captureTarget(item))return
      detailsOpen=false;properties.setOpen(false)
      setExpanded(true)
      if(notes.begin([item])){focusNote=true;schedule()}
    },0)
  }
  function schedule() {
    if(!raf) raf=requestAnimationFrame(render)
  }
  function own(event) {
    return event.composedPath().some(node=>node instanceof Element&&node.closest(toolSelector))
  }
  function consume(event) {
    if(event.cancelable) event.preventDefault()
    event.stopImmediatePropagation()
  }
  function hit(event) {return preciseHit(event.clientX,event.clientY)}
  function navigate(direction) {
    const last=selected.at(-1)
    if(!last)return
    const holes=exclusions()
    let next=null
    if(direction==='parent')next=ownParent(last,holes)
    else if(direction==='child')next=ownChildren(last,holes)[0]??null
    else{
      const parent=ownParent(last,holes)
      const siblings=parent?ownChildren(parent,holes):[]
      const index=siblings.indexOf(last)
      if(index>=0)next=siblings[index+(direction==='previous'?-1:1)]??null
    }
    if(candidate(next,holes)){selected=updateSelection(selected,next,false);hover=null;schedule()}
  }
  function move(event) {
    if(own(event)) {hover=null;schedule();return}
    if(drag&&event.pointerId===drag.id) dragRect=areaBetween(drag,{x:event.clientX,y:event.clientY})
    else hover=hit(event)
    schedule()
  }
  function down(event) {
    if(own(event)) return
    consume(event)
    autoPending=null;autoTarget=null
    if(event.button!==0||!event.isPrimary||notes.isEditing()) return
    pressed=event.pointerId
    if(mode==='area') {
      drag={x:event.clientX,y:event.clientY,id:event.pointerId}
      dragRect=null
      hover=null
    } else {
      const el=hit(event)
      if(el){selected=updateSelection(selected,el,mode==='multi'||event.shiftKey)
        if(mode==='single'&&!event.shiftKey&&autoNote)autoTarget={value:el,x:event.clientX,y:event.clientY,id:event.pointerId}
      }
    }
    schedule()
  }
  function up(event) {
    if(event.pointerId===pressed) pressed=null
    if(own(event)) {autoTarget=null;drag=null;dragRect=null;schedule();return}
    consume(event)
    const target=autoTarget;autoTarget=null
    if(target&&event.pointerId===target.id&&Math.abs(target.x-event.clientX)<4&&Math.abs(target.y-event.clientY)<4&&hit(event)===target.value)queueAnnotation({kind:'element',value:target.value})
    if(drag&&event.pointerId===drag.id) {
      const b=areaBetween(drag,{x:event.clientX,y:event.clientY})
      if(b&&b.width>=4&&b.height>=4&&canSelectRect(b,exclusions())){regions=event.shiftKey?[...regions,b].slice(-32):[b];if(!event.shiftKey)queueAnnotation({kind:'region',value:b})}
      else if(Math.abs(drag.x-event.clientX)<4&&Math.abs(drag.y-event.clientY)<4){const el=hit(event);if(el){selected=updateSelection(selected,el,event.shiftKey);if(!event.shiftKey)queueAnnotation({kind:'element',value:el})}}
      drag=null;dragRect=null;schedule()
    }
  }
  function swallow(event) {if(!own(event)) consume(event)}
  function cancelDrag() {autoTarget=null;autoPending=null;drag=null;dragRect=null;hover=null;schedule()}
  function key(event) {
    if(event.key==='Escape') {consume(event);if(!notes.escape(own(event)))stop();return}
    if(own(event)) return
    if(event.key==='Tab'&&!event.ctrlKey&&!event.altKey&&!event.metaKey) return
    // Prevent activation/typing and app shortcuts while the shell is in selection mode.
    consume(event)
    if(notes.isEditing())return
    if(event.key==='ArrowUp') navigate('parent')
    if(event.key==='ArrowDown') navigate('child')
    if(event.key==='ArrowLeft') navigate('previous')
    if(event.key==='ArrowRight') navigate('next')
    if(event.key==='Enter'&&candidate(document.activeElement)) {
      selected=updateSelection(selected,document.activeElement,mode==='multi'||event.shiftKey);if(mode==='single'&&!event.shiftKey)queueAnnotation({kind:'element',value:document.activeElement});schedule()
    }
  }
  function start() {
    if(active) return
    active=true
    setExpanded(true)
    document.documentElement.classList.add('di1-inspecting')
    tailGuard?.abort();tailGuard=null
    previousFocus=initiatingFocus??document.activeElement
    initiatingFocus=null
    controller=new AbortController()
    const options={capture:true,passive:false,signal:controller.signal}
    window.addEventListener('pointermove',move,options)
    window.addEventListener('pointerdown',down,options)
    window.addEventListener('pointerup',up,options)
    for(const event of ['mousedown','mouseup','click','dblclick','auxclick','contextmenu','dragstart','touchstart','touchend']) window.addEventListener(event,swallow,options)
    window.addEventListener('keydown',key,options)
    window.addEventListener('keyup',swallow,options)
    window.addEventListener('pointercancel',event=>{if(event.pointerId===pressed)pressed=null;cancelDrag()},options)
    window.addEventListener('blur',cancelDrag,{signal:controller.signal})
    const regionChanged=event=>{if(!own(event))notes.invalidateRegions();schedule()}
    window.addEventListener('scroll',regionChanged,options)
    window.addEventListener('resize',regionChanged,options)
    document.addEventListener('pointerleave',cancelDrag,options)
    const observer=new ResizeObserver(schedule)
    observer.observe(document.documentElement)
    const mutation=new MutationObserver(records=>{
      if(records.some(record=>!(record.target instanceof Element&&record.target.closest(toolSelector)))) schedule()
    })
    mutation.observe(document.body,{subtree:true,childList:true,attributes:true})
    controller.signal.addEventListener('abort',()=>{observer.disconnect();mutation.disconnect()},{once:true})
    schedule()
  }
  function guardTrailingClick(pointerId) {
    tailGuard?.abort()
    const guard=new AbortController()
    tailGuard=guard
    const options={capture:true,passive:false,signal:guard.signal}
    // Escape can arrive between pointerdown and pointerup. Do not let that
    // already-consumed gesture activate the application after selection exits.
    window.addEventListener('pointerdown',()=>guard.abort(),options)
    window.addEventListener('pointerup',event=>{
      if(event.pointerId!==pointerId) return
      consume(event)
      setTimeout(()=>guard.abort(),150)
    },options)
    window.addEventListener('mouseup',swallow,options)
    window.addEventListener('click',event=>{if(!own(event)) consume(event);guard.abort()},options)
    window.addEventListener('pointercancel',()=>guard.abort(),options)
  }
  function stop() {
    if(pressed!==null) guardTrailingClick(pressed)
    pressed=null;autoTarget=null;autoPending=null;focusNote=false
    active=false
    setExpanded(false)
    document.documentElement.classList.remove('di1-inspecting')
    controller?.abort();controller=null
    notes.invalidateRegions()
    selected=[];regions=[];hover=null;drag=null;dragRect=null;mode='single'
    if(raf) cancelAnimationFrame(raf)
    render()
    if(previousFocus instanceof HTMLElement&&previousFocus.isConnected&&!previousFocus.closest(toolSelector)) previousFocus.focus({preventScroll:true})
    previousFocus=null
  }
  const shortcut=event=>{
    if(event.repeat||!event.ctrlKey||!event.shiftKey||event.altKey||event.metaKey||event.key.toLowerCase()!=='u') return
    consume(event)
    if(active) stop()
    else start()
  }
  window.addEventListener('keydown',shortcut,true)
  render()
  return ()=>{stop();tailGuard?.abort();window.removeEventListener('keydown',shortcut,true);host.remove()}
}
if(import.meta.env.DEV && import.meta.env.IDLEPROJECT_DI1===true) {
  const dispose=mount()
  if(import.meta.hot) import.meta.hot.dispose(dispose)
}
