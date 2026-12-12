// Only used on closed, disposable synthetic profiles. Never log filenames or contents.
import {createHash} from 'node:crypto'
import {createReadStream} from 'node:fs'
import {lstat,readdir} from 'node:fs/promises'
import {join} from 'node:path'
export async function profileFingerprint(root){
 const h=createHash('sha256')
 let entries=0,bytes=0
 async function walk(path,relative){
  const stat=await lstat(path)
  if(stat.isSymbolicLink()||(!stat.isDirectory()&&!stat.isFile()))throw Error('Unsupported profile entry')
  if(++entries>20000)throw Error('Profile entry limit exceeded')
  h.update(JSON.stringify([relative,stat.isDirectory()?'dir':'file'])+'\n')
  if(stat.isDirectory()){
   for(const name of (await readdir(path)).sort())await walk(join(path,name),relative+'/'+name)
  }else{
   bytes+=stat.size
   if(bytes>512*1024*1024)throw Error('Synthetic profile size limit exceeded')
   const f=createHash('sha256')
   let read=0
   for await(const chunk of createReadStream(path)){read+=chunk.length;f.update(chunk);if(read>stat.size)throw Error('Profile changed during snapshot')}
   if(read!==stat.size)throw Error('Profile changed during snapshot')
   h.update(f.digest('hex')+'\n')
  }
 }
 await walk(root,'')
 return h.digest('hex')
}
