import { parseExtensionJson,type ExtensionManifest } from './manifest'
export const DASHBOARD_PROVIDER='pokeidle.hunt.v1'
export const OVERVIEW_PROVIDER='pokeidle.overview.v2'
export const CAPTURE_PROVIDER='pokeidle.capture.v3'
export const AUTONOMOUS_PROVIDER='pokeidle.autonomous.v4'
export const MARKET_PROVIDER='pokeidle.market.v5'
export const CATALOG_PROVIDER='pokeidle.catalog.v6'
export const AUTOMATION_PROVIDER='pokeidle.automation.v7'
export const NATIVE_CONTROL_PROVIDER='pokeidle.native-controls.v8'
export const SIMULATOR_PROVIDER='pokeidle.simulator.v9'
export const DASHBOARD_ID='idleproject.pokeidle'
export const HUNT_METRICS=['trainer','pokemon','profit','kills','captures'] as const
export type HuntMetricKey=typeof HUNT_METRICS[number]
export type RefreshMs=1000|5000
type Base=Readonly<{metrics:readonly HuntMetricKey[];intervals:readonly [1000,5000];defaultInterval:5000}>
export type DynamicDashboard=Base&(Readonly<{version:1;provider:typeof DASHBOARD_PROVIDER}>|Readonly<{version:2;provider:typeof OVERVIEW_PROVIDER;sections:readonly ['inventory','market']}>|Readonly<{version:3;provider:typeof CAPTURE_PROVIDER;sections:readonly ['inventory','market']}>|Readonly<{version:4;provider:typeof AUTONOMOUS_PROVIDER;sections:readonly ['inventory','market']}>|Readonly<{version:5;provider:typeof MARKET_PROVIDER;sections:readonly ['inventory','market']}>|Readonly<{version:6;provider:typeof CATALOG_PROVIDER;sections:readonly ['inventory','market']}>|Readonly<{version:7;provider:typeof AUTOMATION_PROVIDER;sections:readonly ['inventory','market','automation']}>|Readonly<{version:8;provider:typeof NATIVE_CONTROL_PROVIDER;sections:readonly ['inventory','market','automation']}>|Readonly<{version:9;provider:typeof SIMULATOR_PROVIDER;sections:readonly ['inventory','market','automation','simulator']}>)
export function refreshMs(value:unknown):RefreshMs|null{return value===1000||value===5000?value:null}
export function parseDynamicDashboard(text:string):DynamicDashboard|null{
 try{
  const v=parseExtensionJson(text,16384) as Record<string,unknown>
  if(!v||typeof v!=='object'||Array.isArray(v)||v.defaultInterval!==5000||!Array.isArray(v.intervals)||v.intervals.length!==2||v.intervals[0]!==1000||v.intervals[1]!==5000||!Array.isArray(v.metrics)||!v.metrics.length||v.metrics.length>HUNT_METRICS.length||!v.metrics.every(k=>HUNT_METRICS.includes(k))||new Set(v.metrics).size!==v.metrics.length)return null
  const base={metrics:Object.freeze([...v.metrics]) as readonly HuntMetricKey[],intervals:Object.freeze([1000,5000] as const),defaultInterval:5000 as const}
  if(v.version===1&&v.provider===DASHBOARD_PROVIDER&&Object.keys(v).length===5)return Object.freeze({...base,version:1,provider:DASHBOARD_PROVIDER})
  if(v.version===2&&v.provider===OVERVIEW_PROVIDER&&Object.keys(v).length===6&&Array.isArray(v.sections)&&v.sections.length===2&&v.sections[0]==='inventory'&&v.sections[1]==='market')return Object.freeze({...base,version:2,provider:OVERVIEW_PROVIDER,sections:Object.freeze(['inventory','market'] as const)})
  if(v.version===3&&v.provider===CAPTURE_PROVIDER&&Object.keys(v).length===6&&Array.isArray(v.sections)&&v.sections.length===2&&v.sections[0]==='inventory'&&v.sections[1]==='market')return Object.freeze({...base,version:3,provider:CAPTURE_PROVIDER,sections:Object.freeze(['inventory','market'] as const)})
  if(v.version===4&&v.provider===AUTONOMOUS_PROVIDER&&Object.keys(v).length===6&&Array.isArray(v.sections)&&v.sections.length===2&&v.sections[0]==='inventory'&&v.sections[1]==='market')return Object.freeze({...base,version:4,provider:AUTONOMOUS_PROVIDER,sections:Object.freeze(['inventory','market'] as const)})
  if(v.version===5&&v.provider===MARKET_PROVIDER&&Object.keys(v).length===6&&Array.isArray(v.sections)&&v.sections.length===2&&v.sections[0]==='inventory'&&v.sections[1]==='market')return Object.freeze({...base,version:5,provider:MARKET_PROVIDER,sections:Object.freeze(['inventory','market'] as const)})
  if(v.version===6&&v.provider===CATALOG_PROVIDER&&Object.keys(v).length===6&&Array.isArray(v.sections)&&v.sections.length===2&&v.sections[0]==='inventory'&&v.sections[1]==='market')return Object.freeze({...base,version:6,provider:CATALOG_PROVIDER,sections:Object.freeze(['inventory','market'] as const)})
  if(v.version===7&&v.provider===AUTOMATION_PROVIDER&&Object.keys(v).length===6&&Array.isArray(v.sections)&&v.sections.length===3&&v.sections[0]==='inventory'&&v.sections[1]==='market'&&v.sections[2]==='automation')return Object.freeze({...base,version:7,provider:AUTOMATION_PROVIDER,sections:Object.freeze(['inventory','market','automation'] as const)})
  if(v.version===8&&v.provider===NATIVE_CONTROL_PROVIDER&&Object.keys(v).length===6&&Array.isArray(v.sections)&&v.sections.length===3&&v.sections[0]==='inventory'&&v.sections[1]==='market'&&v.sections[2]==='automation')return Object.freeze({...base,version:8,provider:NATIVE_CONTROL_PROVIDER,sections:Object.freeze(['inventory','market','automation'] as const)})
  if(v.version===9&&v.provider===SIMULATOR_PROVIDER&&Object.keys(v).length===6&&Array.isArray(v.sections)&&v.sections.length===4&&v.sections[0]==='inventory'&&v.sections[1]==='market'&&v.sections[2]==='automation'&&v.sections[3]==='simulator')return Object.freeze({...base,version:9,provider:SIMULATOR_PROVIDER,sections:Object.freeze(['inventory','market','automation','simulator'] as const)})
  return null
 }catch{return null}
}
export function dashboardManifestCompatible(m:ExtensionManifest):boolean{
 return m.id===DASHBOARD_ID&&m.scope.kind==='game'&&m.scope.origins.length===1&&m.scope.origins[0]==='https://pokeidle.io'&&m.permissions.length===2&&m.permissions.includes('panel.render')&&m.permissions.includes('game.state.read')&&m.files.length===1&&m.files[0].path==='dashboard.json'
}
