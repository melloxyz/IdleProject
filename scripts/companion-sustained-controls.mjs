import assert from 'node:assert/strict'

// Verification-only controls. Pause before changing a controlled select so a
// scheduled read cannot take the renderer's pending lock between UI calls.
export function createCompanionControls({run,until,pcClick,liveCommand,pauseLabel,resumeLabel}){
  const label=()=>run('document.querySelector("[data-companion-action=pause]")?.textContent.trim()')
  const idle=()=>until(()=>run('document.querySelector("[data-testid=companion-panel]")?.getAttribute("aria-busy")==="false"&&!document.querySelector("[data-companion-action=interval]")?.disabled'),'Companion idle')
  async function setPolling(enabled){
    const expected=enabled?pauseLabel:resumeLabel
    await until(async()=>[pauseLabel,resumeLabel].includes(await label()),'Companion polling control')
    if(await label()!==expected)await pcClick('pause')
    await until(async()=>await label()===expected,'Companion polling state')
    if(!enabled)await idle()
  }
  async function configureInterval(ms){
    assert.ok(ms===1000||ms===5000)
    await setPolling(false)
    const target=JSON.stringify(String(ms))
    await until(()=>run('(()=>{const s=document.querySelector("[data-companion-action=interval]");if(!s||s.disabled||document.querySelector("[data-testid=companion-panel]")?.getAttribute("aria-busy")!=="false")return false;if(s.value!=='+target+'){s.value='+target+';s.dispatchEvent(new Event("change",{bubbles:true}))}return true})()'),'interval control ready')
    await until(async()=>{
      const ready=await run('document.querySelector("[data-companion-action=interval]")?.value==='+target+'&&!document.querySelector("[data-companion-action=interval]").disabled&&document.querySelector("[data-testid=companion-panel]")?.getAttribute("aria-busy")==="false"')
      if(!ready)return false
      const result=await liveCommand('status')
      return result.authorized&&result.interval===ms
    },'interval saved')
    await setPolling(true)
  }
  return {setPolling,configureInterval}
}
