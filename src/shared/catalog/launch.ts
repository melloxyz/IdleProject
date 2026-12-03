import type { GameCatalog } from './types'
import type { WorkspaceSnapshot } from '../types'
import type { WorkspaceAction } from '../workspace'
import { matchCatalogTabs } from './matching'
import { catalogUrl } from './urls'
import { hasControlCharacters, isSafeId } from '../security'

export type CatalogLaunchRequest = { id: string; name: string; referral: boolean; revision: number; tabId?: string }

export function validateCatalogLaunch(value: unknown): value is CatalogLaunchRequest {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      ![Object.prototype,null].includes(Object.getPrototypeOf(value))) return false
  const v = value as Record<string, unknown>
  return Object.keys(v).every(k=>['id','name','referral','revision','tabId'].includes(k)) &&
    ['id','name','referral','revision'].every(k=>Object.hasOwn(v,k)) &&
    typeof v.id==='string' && v.id.length<=64 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(v.id) &&
    typeof v.name==='string' && v.name.length<=256 && Boolean(v.name.trim()) && !hasControlCharacters(v.name) &&
    typeof v.referral==='boolean' && typeof v.revision==='number' && Number.isSafeInteger(v.revision) && v.revision>=0 &&
    (!Object.hasOwn(v,'tabId') || isSafeId(v.tabId))
}

/** Resolve an explicit launch against the current validated catalog and workspace, never renderer URLs. */
export function planCatalogLaunch(snapshot: WorkspaceSnapshot, catalog: GameCatalog, request: CatalogLaunchRequest,
  ids: {tabId:string;accountId:string}): {actions:WorkspaceAction[];accountId:string;initialUrl:string} | null {
  if (!validateCatalogLaunch(request) || request.revision!==catalog.revision || Object.keys(snapshot.accounts).length>=4096 ||
      !isSafeId(ids.accountId) || Object.hasOwn(snapshot.accounts,ids.accountId)) return null
  const entry=catalog.entries.find(e=>e.id===request.id && e.enabled)
  if (!entry) return null
  const home=catalogUrl(entry.canonicalUrl)
  const initialUrl=request.referral?catalogUrl(entry.referral?.url):home
  if (!home || !initialUrl || new URL(home).origin!==new URL(initialUrl).origin) return null
  const matches=matchCatalogTabs(entry,snapshot.tabs)
  const candidates=[...matches.visible,...matches.archived]
  if (request.tabId ? !candidates.includes(request.tabId) : candidates.length>1) return null
  const existing=request.tabId??candidates[0]
  const tabId=existing??ids.tabId
  const actions:WorkspaceAction[]=[]
  if (existing) {
    actions.push({type:matches.archived.includes(existing)?'tab/reopen':'tab/activate',id:existing})
  } else {
    if (snapshot.tabs.length>=4096 || !isSafeId(tabId) || snapshot.tabs.some(t=>t.id===tabId)) return null
    actions.push({type:'tab/create',id:tabId,name:entry.name,baseUrl:home})
  }
  actions.push({type:'account/create',id:ids.accountId,tabId,name:request.name.trim(),url:home},
    {type:'account/activate',id:ids.accountId},{type:'account/setStatus',id:ids.accountId,status:'running'})
  return {actions,accountId:ids.accountId,initialUrl}
}
