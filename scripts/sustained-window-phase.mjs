// Test-only window setup. Never re-show a window during timed samples.
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))
function matches(win,phase){
 if(!['visible','hidden'].includes(phase))throw Error('Invalid sustained window phase')
 return !win.isDestroyed()&&win.isVisible()===(phase==='visible')&&(phase==='hidden'||!win.isMinimized())
}
export function assertWindowPhase(win,phase){
 if(!matches(win,phase)){
  const destroyed=win.isDestroyed()
  const state=destroyed?'destroyed':win.isMinimized()?'minimized':win.isVisible()?'visible':'hidden'
  throw Error('Sustained window visibility mismatch: '+phase+'; observed='+state)
 }
}
export async function prepareWindowPhase(win,phase,{wait=sleep}={}){
 if(!['visible','hidden'].includes(phase))throw Error('Invalid sustained window phase')
 for(let attempt=0;attempt<3;attempt++){
  if(win.isDestroyed())throw Error('Sustained window destroyed')
  if(phase==='visible')win.showInactive();else win.hide()
  for(let i=0;i<10;i++){
   await wait(200)
   if(matches(win,phase)){
    await wait(1000)
    if(matches(win,phase))return
    break
   }
  }
 }
 throw Error('Sustained window visibility did not stabilize: '+phase)
}
