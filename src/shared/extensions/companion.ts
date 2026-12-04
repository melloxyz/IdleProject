import type { Account, Locale, PanelGeometry } from '../types'
import type { HuntSnapshot } from './hunt'
import {NATIVE_AUTOMATION_KEYS,type NativeAutomation,type NativeAutomationKey,type AutomationOutcome} from './nativeAutomation'
import type { InventorySnapshot,MarketSnapshot,CatalogSnapshot } from './inventoryMarket'
import { refreshMs,type RefreshMs } from './dynamicDashboard'
export function nativeCompanionPanels(panels:PanelGeometry[],fullIds:readonly string[]):PanelGeometry[]{
  const replaced=panels.filter(p=>fullIds.includes(p.accountId))
  return panels.filter(p=>!fullIds.includes(p.accountId)&&!replaced.some(r=>p.contents.x<r.contents.x+r.contents.width&&p.contents.x+p.contents.width>r.contents.x&&p.contents.y<r.contents.y+r.contents.height&&p.contents.y+p.contents.height>r.contents.y))
}
export const COMPANION_ORIGIN='https://pokeidle.io'
export type CompanionCommand={kind:'open'|'close'|'status'|'read'|'enable'|'disable'|'capture';accountId:string}|{kind:'interval';accountId:string;interval:RefreshMs}|{kind:'automationSet';accountId:string;key:NativeAutomationKey;desired:boolean;expected:boolean}
export type CompanionHud=Readonly<{status:'ready'|'partial'|'unavailable';level:number|null;gold:number|null;xp:Readonly<{current:number;required:number}>|null;hunt:HuntSnapshot;inventory?:InventorySnapshot;inventoryAgeSeconds?:number;market?:MarketSnapshot;marketAgeSeconds?:number;catalog?:CatalogSnapshot;automation?:NativeAutomation|null;automationVip?:true|null}>
export type CompanionResult=Readonly<{status:'preview'|'locked'|'ready'|'partial'|'unavailable';authorized:boolean;hud:CompanionHud|null;live?:true;interval?:RefreshMs;automationOutcome?:AutomationOutcome}>
export function validateCompanionCommand(value:unknown):value is CompanionCommand{
  if(!value||typeof value!=='object'||Array.isArray(value)||!Object.hasOwn(value,'kind')||!Object.hasOwn(value,'accountId'))return false
  const v=value as CompanionCommand
  const pattern=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/
  const account=typeof v.accountId==='string'&&pattern.exec(v.accountId)?.[0]===v.accountId
  return account&&(v.kind==='automationSet'?Object.keys(v).length===5&&Object.hasOwn(v,'key')&&Object.hasOwn(v,'desired')&&Object.hasOwn(v,'expected')&&NATIVE_AUTOMATION_KEYS.includes(v.key)&&typeof v.desired==='boolean'&&typeof v.expected==='boolean'&&v.expected!==v.desired:v.kind==='interval'?Object.keys(v).length===3&&Object.hasOwn(value,'interval')&&refreshMs(v.interval)!==null:Object.keys(v).length===2&&['open','close','status','read','enable','disable','capture'].includes(v.kind))
}
export function companionEligible(url:string):boolean{
  try{const u=new URL(url);return u.origin===COMPANION_ORIGIN&&!u.username&&!u.password}catch{return false}
}
export function companionPanelAccount(id:string|null,account:Pick<Account,'id'|'homeUrl'|'status'|'poppedOut'>|undefined,hubOpen:boolean):string|null{
  return !hubOpen&&id&&account?.id===id&&account.status==='running'&&!account.poppedOut&&companionEligible(account.homeUrl)?id:null
}
const en={title:'PokeIdle Companion',preview:'Preview: live game data is not enabled in this version.',refresh:'Refresh data',returnToGame:'Return to game',enable:'Allow read-only access',disable:'Revoke access',locked:'Read-only access requires your consent.',ready:'Read-only data',partial:'Some indicators are unavailable.',unavailable:'Data unavailable. Refresh when the session is ready.',level:'Level',gold:'Gold balance',xp:'Level progress',consent:'Allow read-only HUD access?',consentDetail:'Only level, displayed gold, current-level XP and displayed Hunt totals, hourly rates and session status. No game actions.',loading:'Loading…',account:'Account',cancel:'Cancel',confirm:'Allow',scope:'Read-only · No game actions',waiting:'Refresh to read current indicators.'}
type Key=keyof typeof en
const labels:Record<Locale,Record<Key,string>>={
 en,
 pt:{title:'PokeIdle Companion',preview:'Prévia: a leitura de dados reais do jogo ainda não está habilitada.',refresh:'Atualizar dados',returnToGame:'Voltar ao jogo',enable:'Permitir somente leitura',disable:'Revogar acesso',locked:'O acesso de leitura requer seu consentimento.',ready:'Dados de leitura',partial:'Alguns indicadores estão indisponíveis.',unavailable:'Dados indisponíveis. Atualize quando a sessão estiver pronta.',level:'Nível',gold:'Saldo de gold',xp:'Progresso do nível',consent:'Permitir leitura do HUD?',consentDetail:'Somente nível, gold exibido, XP do nível atual e totais, taxas por hora e estado da sessão de hunt exibidos. Nenhuma ação no jogo.',loading:'Carregando…',account:'Conta',cancel:'Cancelar',confirm:'Permitir',scope:'Somente leitura · Nenhuma ação no jogo',waiting:'Atualize para ler os indicadores atuais.'},
 es:{title:'PokeIdle Companion',preview:'Vista previa: los datos reales del juego aún no están habilitados.',refresh:'Actualizar datos',returnToGame:'Volver al juego',enable:'Permitir solo lectura',disable:'Revocar acceso',locked:'El acceso de lectura requiere consentimiento.',ready:'Datos de lectura',partial:'Algunos indicadores no están disponibles.',unavailable:'Datos no disponibles. Actualiza cuando la sesión esté lista.',level:'Nivel',gold:'Saldo de oro',xp:'Progreso del nivel',consent:'¿Permitir lectura del HUD?',consentDetail:'Solo nivel, oro mostrado, XP del nivel actual y totales, tasas por hora y estado de la sesión de caza mostrados. Sin acciones en el juego.',loading:'Cargando…',account:'Cuenta',cancel:'Cancelar',confirm:'Permitir',scope:'Solo lectura · Sin acciones en el juego',waiting:'Actualiza para leer los indicadores actuales.'},
 'zh-Hans':{title:'PokeIdle Companion',preview:'预览：尚未启用真实游戏数据读取。',refresh:'刷新数据',returnToGame:'返回游戏',enable:'允许只读访问',disable:'撤销访问',locked:'只读访问需要您的同意。',ready:'只读数据',partial:'部分指标不可用。',unavailable:'数据不可用。会话就绪后请刷新。',level:'等级',gold:'金币余额',xp:'当前等级进度',consent:'允许读取 HUD？',consentDetail:'仅等级、显示的金币、当前等级经验和狩猎总量、每小时速率及会话状态。不执行游戏操作。',loading:'加载中…',account:'账户',cancel:'取消',confirm:'允许',scope:'只读 · 不执行游戏操作',waiting:'刷新以读取当前指标。'}
}
export function companionText(locale:Locale,key:Key):string{return labels[locale][key]}
