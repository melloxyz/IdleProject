import type { GameCatalog } from './types'
import type { WorkspaceSnapshot } from '../types'
import type { WorkspaceAction } from '../workspace'
import { matchCatalogTabs } from './matching'
import { catalogUrl } from './urls'
import { hasControlCharacters, isSafeId } from '../security'

type CatalogLaunchBase = { id: string; revision: number }
export type CatalogNewAccountRequest = CatalogLaunchBase & { name: string; referral: boolean; tabId?: string; newTabName?: string; firstTab?: true }
export type CatalogOpenRequest = CatalogLaunchBase & { openExisting: true; tabId: string; accountId?: string }
export type CatalogLaunchRequest = CatalogNewAccountRequest | CatalogOpenRequest
const validName = (value: unknown): value is string =>
  typeof value==='string' && value.length<=256 && Boolean(value.trim()) && !hasControlCharacters(value)

export function validateCatalogLaunch(value: unknown): value is CatalogLaunchRequest {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      ![Object.prototype,null].includes(Object.getPrototypeOf(value))) return false
  const v = value as Record<string, unknown>
  if (!['id','revision'].every(k=>Object.hasOwn(v,k)) ||
      typeof v.id!=='string' || v.id.length>64 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(v.id) ||
      typeof v.revision!=='number' || !Number.isSafeInteger(v.revision) || v.revision<0) return false
  if (v.openExisting===true) {
    return Object.keys(v).every(k=>['id','revision','openExisting','tabId','accountId'].includes(k)) &&
      Object.hasOwn(v,'tabId') && isSafeId(v.tabId) &&
      (!Object.hasOwn(v,'accountId') || isSafeId(v.accountId))
  }
  return Object.keys(v).every(k=>['id','name','referral','revision','tabId','newTabName','firstTab'].includes(k)) &&
    Object.hasOwn(v,'name') && validName(v.name) && Object.hasOwn(v,'referral') && typeof v.referral==='boolean' &&
    (!Object.hasOwn(v,'tabId') || isSafeId(v.tabId)) &&
    (!Object.hasOwn(v,'newTabName') || (validName(v.newTabName) && !Object.hasOwn(v,'tabId'))) &&
    (!Object.hasOwn(v,'firstTab') || (v.firstTab===true && validName(v.newTabName)))
}

type CatalogLaunchPlan = { actions: WorkspaceAction[] } & (
  { accountId: string; initialUrl: string } | { accountId: null; initialUrl: null }
)

/** Resolve an explicit launch against the current validated catalog and workspace, never renderer URLs. */
export function planCatalogLaunch(snapshot: WorkspaceSnapshot, catalog: GameCatalog, request: CatalogLaunchRequest,
  ids: {tabId:string;accountId:string}): CatalogLaunchPlan | null {
  if (!validateCatalogLaunch(request) || request.revision!==catalog.revision) return null
  const entry=catalog.entries.find(e=>e.id===request.id && e.enabled)
  if (!entry) return null
  const home=catalogUrl(entry.canonicalUrl)
  if (!home) return null
  const matches=matchCatalogTabs(entry,snapshot.tabs)
  const candidates=[...matches.visible,...matches.archived]
  const activation=(id:string):WorkspaceAction=>({type:matches.archived.includes(id)?'tab/reopen':'tab/activate',id})
  if ('openExisting' in request) {
    if (!candidates.includes(request.tabId)) return null
    const actions:WorkspaceAction[]=[activation(request.tabId)]
    if (request.accountId) {
      const account=snapshot.accounts[request.accountId]
      const tab=snapshot.tabs.find(t=>t.id===request.tabId)
      if (!Object.hasOwn(snapshot.accounts,request.accountId) || !account || account.tabId!==request.tabId ||
          !tab?.accountOrder.includes(account.id)) return null
      actions.push({type:'account/activate',id:account.id})
      if (account.status==='closed') actions.push({type:'account/setStatus',id:account.id,status:'running'})
    }
    return {actions,accountId:null,initialUrl:null}
  }
  if (Object.keys(snapshot.accounts).length>=4096 ||
      !isSafeId(ids.accountId) || Object.hasOwn(snapshot.accounts,ids.accountId)) return null
  const initialUrl=request.referral?catalogUrl(entry.referral?.url):home
  if (!initialUrl || new URL(home).origin!==new URL(initialUrl).origin) return null
  if (request.firstTab && candidates.length) return null
  if (!request.newTabName && (request.tabId ? !candidates.includes(request.tabId) : candidates.length>1)) return null
  const existing=request.newTabName?undefined:request.tabId??candidates[0]
  const tabId=existing??ids.tabId
  const actions:WorkspaceAction[]=[]
  if (existing) {
    actions.push(activation(existing))
  } else {
    if (snapshot.tabs.length>=4096 || !isSafeId(tabId) || snapshot.tabs.some(t=>t.id===tabId)) return null
    actions.push({type:'tab/create',id:tabId,name:request.newTabName?.trim()??entry.name,baseUrl:home})
  }
  actions.push({type:'account/create',id:ids.accountId,tabId,name:request.name.trim(),url:home},
    {type:'account/activate',id:ids.accountId},{type:'account/setStatus',id:ids.accountId,status:'running'})
  return {actions,accountId:ids.accountId,initialUrl}
}
