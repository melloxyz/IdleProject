// Pure viewport geometry. No DOM, app state, content or external capabilities.
export function rect(x,y,width,height) {
  if (![x,y,width,height,x+width,y+height].every(Number.isFinite) || width<=0 || height<=0) return null
  return {x,y,width,height}
}
export function intersects(a,b) {
  return a.x < b.x+b.width && a.x+a.width > b.x &&
    a.y < b.y+b.height && a.y+a.height > b.y
}
export function areaBetween(a,b) {
  return rect(Math.min(a.x,b.x),Math.min(a.y,b.y),Math.abs(a.x-b.x),Math.abs(a.y-b.y))
}
function validRect(value){
  return !!value&&typeof value==='object'&&rect(value.x,value.y,value.width,value.height)!==null
}
export function canSelectRect(candidate,excluded) {
  return validRect(candidate)&&Array.isArray(excluded)&&excluded.every(hole=>validRect(hole)&&!intersects(candidate,hole))
}
// Unknown/misaligned native geometry must not be interpreted as an empty exclusion.
export function nativeHole(frame,headers){
  if(!validRect(frame)||!Array.isArray(headers)||headers.length!==1||!validRect(headers[0]))return null
  const header=headers[0],epsilon=0.01
  if(Math.abs(frame.x-header.x)>epsilon||Math.abs(frame.y-header.y)>epsilon||Math.abs(frame.width-header.width)>epsilon)return null
  const bottom=header.y+header.height
  if(bottom>=frame.y+frame.height)return null
  return rect(frame.x,bottom,frame.width,frame.y+frame.height-bottom)
}
export function updateSelection(current,target,additive,limit=32) {
  if (target===null) return current
  if (!additive) return [target]
  if (current.includes(target)) return current.filter(item=>item!==target)
  return current.length<limit ? [...current,target] : current
}
