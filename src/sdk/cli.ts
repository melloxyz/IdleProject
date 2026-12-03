import { packLocalExtension, verifyLocalExtension } from './extensionSdk'
const usage='Usage:\n  node dist/extension-sdk/cli.mjs pack <source-directory> <output.idleext> <host-version>\n  node dist/extension-sdk/cli.mjs verify <package.idleext> <host-version>'
async function main(){
  const [command,...args]=process.argv.slice(2)
  if(command==='--help'&&args.length===0){console.log(usage);return}
  const pkg=command==='pack'&&args.length===3?await packLocalExtension(args[0],args[1],args[2]):
    command==='verify'&&args.length===2?await verifyLocalExtension(args[0],args[1]):null
  if(!pkg){console.error(usage);process.exitCode=1;return}
  console.log(JSON.stringify({id:pkg.manifest.id,version:pkg.manifest.version,engine:pkg.manifest.engine,digest:pkg.digest,permissions:pkg.manifest.permissions,provenance:'local-unverified'},null,2))
}
void main().catch(()=>{console.error('Extension SDK: operation failed. Check input format, compatibility, file access and whether output already exists.');process.exitCode=1})
