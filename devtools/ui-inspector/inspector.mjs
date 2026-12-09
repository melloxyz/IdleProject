// DI1 only: own shell DOM, local transient geometry. No bridge, game access or data export.
import { rect, areaBetween, canSelectRect, updateSelection } from './selection.mjs'
import './inspector.css'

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
    if(style.display==='contents'||style.display==='inline') continue
    if(style.visibility==='hidden'||style.visibility==='collapse'||style.display==='none') return null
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
  const b=clippedBox(element)
  // A direct shell hit inside a rendered dialog/menu may overlap a dormant native view.
  // Never apply this exception to a drag region or a non-portal ancestor.
  const portal=element.closest('[role="dialog"],[role="alertdialog"],[role="menu"],[role="listbox"]')
  if(portal&&!element.querySelector('[data-di1-native-frame]')&&holes!==null) return b
  return canSelectRect(b,holes)?b:null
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
  host.append(bar,overlay)
  document.body.append(host)
  const status=document.createElement('span')
  status.className='di1-status'
  status.setAttribute('role','status')
  const name=document.createElement('strong')
  name.textContent='UI Inspector'
  bar.append(name)
  let initiatingFocus=null,pressed=null,tailGuard=null,active=false,mode='single',selected=[],regions=[],hover=null,drag=null,dragRect=null,raf=0,controller=null,previousFocus=null
  const btn=(label,fn)=>{
    const el=document.createElement('button')
    el.type='button'
    el.textContent=label
    el.addEventListener('click',fn)
    bar.append(el)
    return el
  }
  const toggle=btn('Select',()=>active?stop():start())
  toggle.setAttribute('aria-pressed','false')
  toggle.setAttribute('aria-keyshortcuts','Control+Shift+U')
  toggle.title='Ctrl+Shift+U'
  bar.addEventListener('pointerdown',()=>{if(!active) initiatingFocus=document.activeElement},true)
  const multi=btn('Multi',()=>setMode('multi'))
  const area=btn('Area',()=>setMode('area'))
  const parent=btn('Parent',()=>navigate('parent'))
  const child=btn('Child',()=>navigate('child'))
  btn('Clear',()=>{selected=[];regions=[];schedule()})
  btn('Move',()=>{host.classList.toggle('di1-left')})
  bar.append(status)
  function setMode(value) {
    mode=mode===value?'single':value
    if(!active) start()
    drag=null;dragRect=null;schedule()
  }
  function draw(b,kind) {
    if(!b) return
    const outline=document.createElement('div')
    outline.className='di1-outline di1-'+kind
    Object.assign(outline.style,{left:b.x+'px',top:b.y+'px',width:b.width+'px',height:b.height+'px'})
    overlay.append(outline)
  }
  function render() {
    raf=0
    overlay.replaceChildren()
    const holes=exclusions()
    selected=selected.filter(element=>candidate(element,holes)!==null)
    regions=regions.filter(region=>canSelectRect(region,holes))
    if(active) {
      for(const element of selected) draw(candidate(element,holes),'selected')
      for(const region of regions) draw(region,'selected')
      if(hover&&!selected.includes(hover)) draw(candidate(hover,holes),'hover')
      if(dragRect) draw(dragRect,canSelectRect(dragRect,holes)?'hover':'blocked')
    }
    const count=selected.length+regions.length
    const label=active?mode+' | '+count+' selected':'Off'
    if(status.textContent!==label) status.textContent=label
    toggle.setAttribute('aria-pressed',String(active))
    multi.setAttribute('aria-pressed',String(active&&mode==='multi'))
    area.setAttribute('aria-pressed',String(active&&mode==='area'))
    parent.disabled=!active||selected.length===0
    child.disabled=!active||selected.length===0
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
  function hit(event) {
    const el=document.elementFromPoint(event.clientX,event.clientY)
    return candidate(el)?el:null
  }
  function navigate(direction) {
    const last=selected.at(-1)
    if(!last) return
    const next=direction==='parent'?last.parentElement:[...last.children].find(el=>candidate(el))
    if(candidate(next)) {selected=updateSelection(selected,next,false);schedule()}
  }
  function move(event) {
    if(own(event)) {hover=null;schedule();return}
    if(drag&&event.pointerId===drag.id) dragRect=areaBetween(drag,{x:event.clientX,y:event.clientY})
    else hover=document.elementFromPoint(event.clientX,event.clientY)
    schedule()
  }
  function down(event) {
    if(own(event)) return
    consume(event)
    if(event.button!==0||!event.isPrimary) return
    pressed=event.pointerId
    if(mode==='area') {
      drag={x:event.clientX,y:event.clientY,id:event.pointerId}
      dragRect=null
      hover=null
    } else {
      const el=hit(event)
      if(el) selected=updateSelection(selected,el,mode==='multi'||event.shiftKey)
    }
    schedule()
  }
  function up(event) {
    if(event.pointerId===pressed) pressed=null
    if(own(event)) {drag=null;dragRect=null;schedule();return}
    consume(event)
    if(drag&&event.pointerId===drag.id) {
      const b=areaBetween(drag,{x:event.clientX,y:event.clientY})
      if(b&&b.width>=4&&b.height>=4&&canSelectRect(b,exclusions())) regions=event.shiftKey?[...regions,b].slice(-32):[b]
      drag=null;dragRect=null;schedule()
    }
  }
  function swallow(event) {if(!own(event)) consume(event)}
  function cancelDrag() {drag=null;dragRect=null;hover=null;schedule()}
  function key(event) {
    if(event.key==='Escape') {consume(event);stop();return}
    if(own(event)) return
    if(event.key==='Tab') return
    // Prevent activation/typing and app shortcuts while the shell is in selection mode.
    consume(event)
    if(event.key==='ArrowUp') navigate('parent')
    if(event.key==='ArrowDown') navigate('child')
    if(event.key==='Enter'&&candidate(document.activeElement)) {
      selected=updateSelection(selected,document.activeElement,mode==='multi'||event.shiftKey);schedule()
    }
  }
  function start() {
    if(active) return
    active=true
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
    window.addEventListener('scroll',schedule,options)
    window.addEventListener('resize',schedule,options)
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
    pressed=null
    active=false
    controller?.abort();controller=null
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
