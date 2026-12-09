import {intrinsicTag,sourceAttribute,resolveSource,validDescriptor} from './source-registry.mjs'
const maxCoordinate=100000
const maxDepth=8
const roles=new Set('alert alertdialog application article banner button cell checkbox columnheader combobox complementary contentinfo definition dialog directory document feed figure form grid gridcell group heading img link list listbox listitem log main marquee math menu menubar menuitem menuitemcheckbox menuitemradio meter navigation none note option presentation progressbar radio radiogroup region row rowgroup rowheader scrollbar search searchbox separator slider spinbutton status switch tab table tablist tabpanel term textbox timer toolbar tooltip tree treegrid treeitem'.split(' '))
const safeNumber=value=>typeof value==='number'&&Number.isFinite(value)&&Math.abs(value)<=maxCoordinate?Math.round(value*100)/100:null
const oneOf=(value,values)=>values.includes(value)?value:null
function safeRect(value){
  if(!value)return null
  const result={x:safeNumber(value.x),y:safeNumber(value.y),width:safeNumber(value.width),height:safeNumber(value.height)}
  return Object.values(result).includes(null)||result.width<=0||result.height<=0?null:result
}
export function safeBuildContext(value){
  return {version:typeof value?.version==='string'&&/^\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(value.version)?value.version:null,
    commit:typeof value?.commit==='string'&&/^[a-f0-9]{40}$/.test(value.commit)?value.commit:null,
    dirty:typeof value?.dirty==='boolean'?value.dirty:null}
}
function context(options){
  const root=options.document.documentElement,view=options.document.defaultView
  return {viewport:{width:safeNumber(view?.innerWidth),height:safeNumber(view?.innerHeight)},
    devicePixelRatio:safeNumber(view?.devicePixelRatio),zoom:null,
    locale:oneOf(root?.lang,['en','en-US','pt-BR','pt','es','es-ES','zh','zh-CN','zh-Hans']),
    theme:oneOf(root?.dataset?.theme,['mobbin-light','mobbin-dark']),build:safeBuildContext(options.build)}
}
function allowed(node,options){
  return !!node&&node.isConnected===true&&node.ownerDocument===options.document&&options.eligible(node)===true
}
function safeTag(node){return intrinsicTag(node.localName)?node.localName:null}
function role(node){const value=node.getAttribute('role');return roles.has(value)?value:null}
function pathEntry(node){
  const tag=safeTag(node)
  if(!tag)return null
  let ordinal=1,iterations=0
  for(let sibling=node.previousElementSibling;sibling;sibling=sibling.previousElementSibling){
    if(++iterations>1000)return null
    if(sibling.localName===tag)ordinal++
  }
  return {tag,role:role(node),ordinal}
}
function source(node,options){
  const lookup=options.resolve??resolveSource
  let depth=0
  for(let el=node;el&&depth<maxDepth;el=el.parentElement,depth++){
    if(!allowed(el,options))break
    const tag=safeTag(el)
    const d=tag?lookup(el.getAttribute(sourceAttribute),tag):null
    if(validDescriptor(d)&&d.tag===tag)return {provenance:depth===0?'direct':'ancestor',depth,descriptor:d}
  }
  return {provenance:'unknown',depth:null,descriptor:null}
}
const dimension=/^(?:auto|normal|none|fit-content|min-content|max-content|[-+]?(?:\d{1,6}(?:\.\d{1,5})?|\.\d{1,5})(?:px|%|rem|em)?)$/
const color=/^(?:transparent|currentcolor|#[0-9a-f]{3,8}|rgba?\([0-9.,% /]+\)|hsla?\([0-9.,% /-]+\))$/i
const enumerated={
  display:['none','contents','block','inline','inline-block','flex','inline-flex','grid','inline-grid','table','table-row','table-cell','list-item','flow-root'],
  position:['static','relative','absolute','fixed','sticky'],
  boxSizing:['border-box','content-box'],
  flexDirection:['row','row-reverse','column','column-reverse'],
  flexWrap:['nowrap','wrap','wrap-reverse'],
  justifyContent:['normal','start','end','flex-start','flex-end','center','space-between','space-around','space-evenly','stretch','left','right'],
  alignItems:['normal','start','end','flex-start','flex-end','center','stretch','baseline'],
  overflowX:['visible','hidden','clip','scroll','auto'],overflowY:['visible','hidden','clip','scroll','auto'],
  textAlign:['start','end','left','right','center','justify'],fontStyle:['normal','italic','oblique']
}
function safeStyles(style){
  const out={}
  for(const [key,values] of Object.entries(enumerated)){const value=oneOf(style[key],values);if(value!==null)out[key]=value}
  for(const key of ['width','height','minWidth','maxWidth','minHeight','maxHeight','marginTop','marginRight','marginBottom','marginLeft','paddingTop','paddingRight','paddingBottom','paddingLeft','gap','rowGap','columnGap','fontSize','lineHeight','fontWeight','borderTopWidth','borderRightWidth','borderBottomWidth','borderLeftWidth','borderTopLeftRadius','flexGrow','flexShrink','flexBasis','letterSpacing']){
    const value=style[key];if(typeof value==='string'&&value.length<=40&&dimension.test(value))out[key]=value
  }
  for(const key of ['color','backgroundColor','borderTopColor']){
    const value=style[key];if(typeof value==='string'&&value.length<=64&&color.test(value))out[key]=value
  }
  for(const key of ['gridTemplateColumns','gridTemplateRows']){
    const value=style[key];if(typeof value==='string'&&value.length<=160&&(value==='none'||value.split(' ').every(v=>dimension.test(v))))out[key]=value
  }
  return out
}
export function collectElementMetadata(node,options){
  if(!allowed(node,options))return null
  const visible=safeRect(options.clip(node)),raw=safeRect(node.getBoundingClientRect())
  if(!visible||!raw)return null
  const hierarchy=[]
  let cursor=node
  while(cursor&&hierarchy.length<maxDepth&&allowed(cursor,options)){
    const item=pathEntry(cursor)
    if(!item)break
    hierarchy.unshift(item);cursor=cursor.parentElement
  }
  const selector=hierarchy.map(item=>item.tag+':nth-of-type('+item.ordinal+')').join(' > ')
  const result={kind:'element',tag:safeTag(node),role:role(node),source:source(node,options),selector:selector||null,selectorScope:'relative hierarchy; not globally unique',hierarchy,rect:{raw,visible},styles:safeStyles(options.style(node)),context:context(options)}
  return JSON.stringify(result).length<=8192?result:null
}
export function collectRegionMetadata(region,options){
  const visible=safeRect(region)
  return visible?{kind:'region',rect:{visible},context:context(options)}:null
}

/** Validate imported snapshots against the same allowlists used for live collection. */
export function validateMetadata(m){
  const keys=(v,n)=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===n.length&&n.every(k=>Object.hasOwn(v,k))
  const numeric=v=>v===null||safeNumber(v)===v
  const validRect=v=>keys(v,['x','y','width','height'])&&!!safeRect(v)&&Object.values(v).every(n=>n!==null&&safeNumber(n)===n)
  const roleOk=v=>v===null||roles.has(v)
  if(!m||!['element','region'].includes(m.kind))return false
  const c=m.context
  if(!keys(c,['viewport','devicePixelRatio','zoom','locale','theme','build'])||
    !keys(c.viewport,['width','height'])||!Object.values(c.viewport).every(n=>numeric(n)&&(n===null||n>0))||
    !numeric(c.devicePixelRatio)||(c.devicePixelRatio!==null&&c.devicePixelRatio<=0)||c.zoom!==null||
    ![null,'en','en-US','pt-BR','pt','es','es-ES','zh','zh-CN','zh-Hans'].includes(c.locale)||
    ![null,'mobbin-light','mobbin-dark'].includes(c.theme)||
    !keys(c.build,['version','commit','dirty'])||Object.entries(safeBuildContext(c.build)).some(([k,v])=>v!==c.build[k]))return false
  if(m.kind==='region')return keys(m,['kind','rect','context'])&&keys(m.rect,['visible'])&&validRect(m.rect.visible)
  if(!keys(m,['kind','tag','role','source','selector','selectorScope','hierarchy','rect','styles','context'])||
    !(m.tag===null||intrinsicTag(m.tag))||!roleOk(m.role)||
    !keys(m.rect,['raw','visible'])||!validRect(m.rect.raw)||!validRect(m.rect.visible)||
    m.selectorScope!=='relative hierarchy; not globally unique'||!Array.isArray(m.hierarchy)||m.hierarchy.length>maxDepth||
    !m.hierarchy.every(h=>keys(h,['tag','role','ordinal'])&&intrinsicTag(h.tag)&&roleOk(h.role)&&Number.isSafeInteger(h.ordinal)&&h.ordinal>=1&&h.ordinal<=1001)||
    (m.hierarchy.length&&m.hierarchy.at(-1).tag!==m.tag))return false
  const expected=m.hierarchy.map(h=>h.tag+':nth-of-type('+h.ordinal+')').join(' > ')||null
  if(m.selector!==expected)return false
  const s=m.source
  if(!keys(s,['provenance','depth','descriptor']))return false
  if(s.provenance==='unknown'){if(s.depth!==null||s.descriptor!==null)return false}
  else{
    if(!keys(s.descriptor,['file','line','column','component','tag','anchor'])||!validDescriptor(s.descriptor))return false
    if(s.provenance==='direct'){if(s.depth!==0||s.descriptor.tag!==m.tag)return false}
    else if(s.provenance!=='ancestor'||!Number.isSafeInteger(s.depth)||s.depth<1||s.depth>=maxDepth)return false
  }
  if(!m.styles||typeof m.styles!=='object'||Array.isArray(m.styles))return false
  const styles=safeStyles(m.styles)
  return keys(m.styles,Object.keys(styles))&&Object.entries(styles).every(([k,v])=>m.styles[k]===v)
}

// Revalidate the original DOM instance structurally; never query an imported selector.
export function matchesElementSnapshot(node,snapshot){
  if(!node||snapshot.kind!=='element'||node.isConnected!==true||safeTag(node)!==snapshot.tag)return false
  let current=node
  for(const item of [...snapshot.hierarchy].reverse()){
    if(!current)return false
    const actual=pathEntry(current)
    if(!actual||actual.tag!==item.tag||actual.ordinal!==item.ordinal||actual.role!==item.role)return false
    current=current.parentElement
  }
  const source=snapshot.source
  if(source.provenance!=='unknown'){
    current=node
    for(let i=0;i<source.depth;i++)current=current?.parentElement
    if(!current||current.getAttribute(sourceAttribute)!==source.descriptor.anchor||current.localName!==source.descriptor.tag)return false
  }
  return true
}
