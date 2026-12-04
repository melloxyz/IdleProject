import type { WorkspaceAction } from './workspace'
export function tabRemovalAction(id:string):Extract<WorkspaceAction,{type:'tab/delete'}>{
  return {type:'tab/delete',id,wipeAccounts:true}
}
