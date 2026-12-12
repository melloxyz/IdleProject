import {compareVersions,releaseChannel} from './release-policy.mjs'
export function selectCatalogBaseline(version,tags){
 if(releaseChannel(version)!=='stable'||!Array.isArray(tags))throw Error('Expected stable candidate and ancestor tags')
 const eligible=tags.filter(t=>typeof t==='string'&&/^v(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/.test(t)&&compareVersions(t.slice(1),version)<0)
 eligible.sort((a,b)=>compareVersions(b.slice(1),a.slice(1)))
 if(!eligible.length)throw Error('No earlier stable ancestor release')
 return eligible[0]
}
