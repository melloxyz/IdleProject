// Synthetic fixture only. Count live signal-bound subscriptions, observers and RAF work.
const listeners=new Set(),observers=new Set(),frames=new Set()
let renders=0
const originalAdd=EventTarget.prototype.addEventListener
EventTarget.prototype.addEventListener=function(type,callback,options){
  originalAdd.call(this,type,callback,options)
  if((this===window||this===document)&&options?.signal&&!options.signal.aborted){
    const record={type,callback,signal:options.signal}
    listeners.add(record)
    originalAdd.call(options.signal,'abort',()=>listeners.delete(record),{once:true})
  }
}
const resize=window.ResizeObserver,mutation=window.MutationObserver
function observed(Original){
  return class extends Original{
    observe(...args){super.observe(...args);observers.add(this)}
    disconnect(){super.disconnect();observers.delete(this)}
  }
}
window.ResizeObserver=observed(resize)
window.MutationObserver=observed(mutation)
const request=window.requestAnimationFrame.bind(window),cancel=window.cancelAnimationFrame.bind(window)
window.requestAnimationFrame=callback=>{
  const id=request(time=>{frames.delete(id);renders++;callback(time)})
  frames.add(id);return id
}
window.cancelAnimationFrame=id=>{frames.delete(id);cancel(id)}
window.di4LifecycleSnapshot=()=>({listeners:listeners.size,observers:observers.size,frames:frames.size,renders})
