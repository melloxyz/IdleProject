// DI2: static source descriptors only, no React internals or user data.
export const sourceAttribute='data-di2-source'
const pathPattern=/^src\/renderer\/src\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_.-]+\.tsx$/
export function sourceFile(value) {
  return typeof value==='string'&&value.length<=240&&pathPattern.test(value)&&!value.split('/').some(part=>part==='node_modules'||part==='.'||part==='..')
}
const tags=new Set('a abbr address article aside b bdi bdo blockquote br button caption cite code col colgroup data datalist dd del details dfn dialog div dl dt em fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 header hgroup hr i img input ins kbd label legend li main mark menu meter nav ol optgroup option output p picture pre progress q rp rt ruby s samp section select small span strong sub summary sup table tbody td textarea tfoot th thead time tr u ul var wbr svg g path circle ellipse line polyline polygon rect text tspan defs clipPath mask linearGradient radialGradient stop symbol use title desc'.split(' '))
export const intrinsicTag=value=>typeof value==='string'&&tags.has(value)
export function validDescriptor(d) {
  return !!d&&sourceFile(d.file)&&intrinsicTag(d.tag)&&Number.isSafeInteger(d.line)&&d.line>0&&d.line<=100000&&Number.isSafeInteger(d.column)&&d.column>0&&d.column<=100000&&(d.component===null||typeof d.component==='string'&&/^[A-Z][A-Za-z0-9_$]{0,79}$/.test(d.component))&&d.anchor===d.file+':'+d.line+':'+d.column
}
export function createSourceRegistry() {
  const entries=new Map()
  const conflicts=new Set()
  return {
    register(descriptors){
      if(!Array.isArray(descriptors)||descriptors.length>10000)return
      for(const d of descriptors){
        if(!validDescriptor(d)||conflicts.has(d.anchor))continue
        const value=Object.freeze({file:d.file,line:d.line,column:d.column,component:d.component,tag:d.tag,anchor:d.anchor})
        const previous=entries.get(d.anchor)
        if(previous&&JSON.stringify(previous)!==JSON.stringify(value)){
          entries.delete(d.anchor);conflicts.add(d.anchor)
        }else if(entries.size<50000)entries.set(d.anchor,value)
      }
    },
    get(anchor,tag){
      if(typeof anchor!=='string'||anchor.length>270)return null
      const value=entries.get(anchor)
      return value&&value.tag===tag?value:null
    }
  }
}
const registry=createSourceRegistry()
export const registerSources=descriptors=>registry.register(descriptors)
export const resolveSource=(anchor,tag)=>registry.get(anchor,tag)
