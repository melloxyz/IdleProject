import {Console} from 'node:console'
import {openSync,closeSync,appendFileSync} from 'node:fs'
import {join} from 'node:path'
import {Writable} from 'node:stream'


export function shouldCapturePortableVerification(input:{packaged:boolean;portable:boolean;verifying:boolean;result:string|undefined;specialPhase:boolean}):boolean{
  return input.packaged&&input.portable&&input.verifying&&input.result==='1'&&!input.specialPhase
}

// The caller must validate the disposable verification profile before opening files.
// NSIS Portable ExecWait does not reliably relay the Electron console to its parent.
export function createPortableVerificationConsole(root:string){
  const out=openSync(join(root,'as2-portable-stdout.log'),'wx',0o600)
  let err:number
  try{err=openSync(join(root,'as2-portable-stderr.log'),'wx',0o600)}
  catch(error){closeSync(out);throw error}
  let bytes=0,closed=false
  const stream=(fd:number)=>new Writable({
    write(chunk:Buffer,_encoding,callback){
      bytes+=chunk.length
      if(closed||bytes>8*1024*1024)throw Error('Portable verification output exceeds limit or is closed')
      appendFileSync(fd,chunk)
      callback()
    }
  })
  return {
    console:new Console({stdout:stream(out),stderr:stream(err),ignoreErrors:false,colorMode:false}),
    close(){if(!closed){closed=true;try{closeSync(out)}finally{closeSync(err)}}}
  }
}
