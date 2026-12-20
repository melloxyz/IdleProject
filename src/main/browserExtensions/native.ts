import {session,webContents,type Extension,type Event,type WebContents} from 'electron'
import {partitionForAccount} from '@shared/partition'
import {isBrowserAccountId} from '@shared/browserExtensions/contract'
import type {BrowserViewBinding,NativeExtensionInfo,NativeExtensionSession} from './lifecycle'

const info=(extension:Extension):NativeExtensionInfo=>({id:extension.id,version:extension.version,path:extension.path})
/** Only trusted view construction may bind a native extension session. */
export function bindNativeBrowserView(accountId:string,contents:WebContents,isCurrent:()=>boolean,allowedBlankHost:()=>WebContents|null=()=>null):BrowserViewBinding{
  if(!isBrowserAccountId(accountId)||contents.isDestroyed())throw Error('Invalid account extension binding')
  const ses=contents.session
  if(ses===session.defaultSession||!ses.isPersistent()||ses!==session.fromPartition(partitionForAccount(accountId)))throw Error('Unexpected extension partition')
  const runtime:NativeExtensionSession={
    key:ses,
    list:()=>ses.extensions.getAllExtensions().map(info),
    load:async(path,descriptor,signal)=>{
      if(signal.aborted)throw Error('Extension load cancelled')
      // Register before invoking native load: ready may arrive before its promise.
      let resolveReady!:(value:boolean)=>void
      const ready=new Promise<boolean>(resolve=>{resolveReady=resolve})
      const onReady=(_event:Event,extension:Extension)=>{
        if(extension.id===descriptor.id&&extension.version===descriptor.version)resolveReady(true)
      }
      const onAbort=()=>resolveReady(false)
      ses.extensions.on('extension-ready',onReady)
      signal.addEventListener('abort',onAbort,{once:true})
      try{
        if(signal.aborted)throw Error('Extension load cancelled')
        const loaded=await ses.extensions.loadExtension(path,{allowFileAccess:false})
        // A mismatch is returned for manager-owned cleanup. On cancellation,
        // wait for the actual native promise before freeing the partition.
        if(loaded.id===descriptor.id&&loaded.version===descriptor.version&&!signal.aborted)await ready
        return info(loaded)
      }finally{
        ses.extensions.off('extension-ready',onReady)
        signal.removeEventListener('abort',onAbort)
      }
    },
    remove:id=>ses.extensions.removeExtension(id)
  }
  const blank=(value:WebContents)=>!value.isDestroyed()&&['','about:blank'].includes(value.getURL())
  return {
    key:contents,accountId,runtime,isCurrent,
    isAlive:()=>!contents.isDestroyed(),
    isBlank:()=>blank(contents),
    isOnlyView:()=>{
      const host=allowedBlankHost()
      return webContents.getAllWebContents().every(other=>other.isDestroyed()||other.session!==ses||other===contents||(other===host&&blank(other)))
    }
  }
}
