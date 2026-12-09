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
export function canSelectRect(candidate,excluded) {
  return candidate !== null && Array.isArray(excluded) && excluded.every(hole=>hole!==null&&!intersects(candidate,hole))
}
export function updateSelection(current,target,additive,limit=32) {
  if (target===null) return current
  if (!additive) return [target]
  if (current.includes(target)) return current.filter(item=>item!==target)
  return current.length<limit ? [...current,target] : current
}
