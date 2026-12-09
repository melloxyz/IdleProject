import ts from 'typescript'
import {createRequire} from 'node:module'
import {resolve,relative,dirname,basename,isAbsolute,sep} from 'node:path'
import {realpathSync} from 'node:fs'
import {sourceFile,intrinsicTag,sourceAttribute} from './source-registry.mjs'
export {sourceFile}
const require=createRequire(import.meta.url)
// Vite already locks this source-editing utility; no new runtime or package dependency.
const MagicString=createRequire(require.resolve('vite/package.json'))('magic-string').default
const alias='__idleprojectDi2Register'
const forbidden=new Set(['iframe','webview','object','embed','script','style','foreignObject','canvas','audio','video'])
function componentOf(node){
  for(let p=node.parent;p;p=p.parent){
    if(ts.isFunctionLike(p)){
      let name=p.name&&ts.isIdentifier(p.name)?p.name.text:null
      if(ts.isArrowFunction(p)||ts.isFunctionExpression(p)){
        if(ts.isVariableDeclaration(p.parent)&&p.parent.initializer===p&&ts.isIdentifier(p.parent.name))name=p.parent.name.text
      }
      return name&&/^[A-Z][A-Za-z0-9_$]{0,79}$/.test(name)?name:null
    }
  }
  return null
}
export function eligibleSource(id,root){
  if(typeof id!=='string'||id.includes('?')||id.includes('#')||!isAbsolute(id))return null
  const rel=relative(root,id).split(sep).join('/')
  if(!sourceFile(rel))return null
  try{
    const physical=relative(realpathSync(root),realpathSync(id)).split(sep).join('/')
    return physical===rel?rel:null
  }catch{return null}
}
export function instrumentSource(code,file,{edits=[],registryImport='./source-registry.mjs',append='',mapSource=basename(file)}={}){
  if(!sourceFile(file))throw Error('DI2 source outside approved renderer')
  if(code.length>2_000_000)throw Error('DI2 source exceeds transform limit')
  const ast=ts.createSourceFile(file,code,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX)
  if(ast.parseDiagnostics.length)throw Error('DI2 cannot map malformed JSX: '+file)
  if(code.includes(alias))throw Error('DI2 reserved identifier collision')
  const descriptors=[],changes=[...edits]
  function visit(node){
    if(ts.isJsxElement(node)&&forbidden.has(node.openingElement.tagName.getText(ast)))return
    if(ts.isJsxOpeningElement(node)||ts.isJsxSelfClosingElement(node)){
      const tag=node.tagName.getText(ast)
      if(node.attributes.properties.some(p=>ts.isJsxAttribute(p)&&p.name.getText(ast)===sourceAttribute))throw Error('DI2 reserved source marker collision')
      if(intrinsicTag(tag)){
        const start=node.getStart(ast),pos=ast.getLineAndCharacterOfPosition(start)
        const line=pos.line+1,column=pos.character+1,anchor=file+':'+line+':'+column
        descriptors.push({file,line,column,component:componentOf(node),tag,anchor})
        const end=node.attributes.end
        changes.push({position:end,text:' '+sourceAttribute+'='+JSON.stringify(anchor)})
      }
    }
    ts.forEachChild(node,visit)
  }
  visit(ast)
  if(descriptors.length>10000)throw Error('DI2 source descriptor limit exceeded')
  const out=new MagicString(code)
  for(const edit of changes){
    if(!Number.isInteger(edit.position)||edit.position<0||edit.position>code.length||typeof edit.text!=='string')throw Error('Invalid DI2 insertion')
    out.appendLeft(edit.position,edit.text)
  }
  if(descriptors.length)out.append('\nimport {registerSources as '+alias+'} from '+JSON.stringify(registryImport)+';\n'+alias+'('+JSON.stringify(descriptors)+');\n')
  if(append)out.append(append)
  return {code:out.toString(),map:JSON.parse(out.generateMap({hires:true,source:mapSource,includeContent:false}).toString()),descriptors}
}
export function registryImportFor(id,root){
  let path=relative(dirname(id),resolve(root,'devtools/ui-inspector/source-registry.mjs')).split(sep).join('/')
  if(!path.startsWith('.'))path='./'+path
  return path
}
