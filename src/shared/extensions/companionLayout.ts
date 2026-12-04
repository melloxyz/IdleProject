import type { Locale } from '../types'
import {nativeAutomationText} from './nativeAutomation'
import {simulatorText} from './simulatorText'
const en={dashboard:'Overview',hunt:'Hunt Analyzer',inventory:'Inventory',market:'RMT',navigation:'Companion sections',items:'Item types observed',marketPending:'Market integration pending',details:'View details'}
type Key=keyof typeof en
const labels:Record<Locale,Record<Key,string>>={
 en,
 pt:{dashboard:'Dashboard',hunt:'Hunt Analyzer',inventory:'Inventário',market:'RMT',navigation:'Seções do Companion',items:'Tipos de itens observados',marketPending:'Integração do mercado pendente',details:'Ver detalhes'},
 es:{dashboard:'Resumen',hunt:'Hunt Analyzer',inventory:'Inventario',market:'RMT',navigation:'Secciones de Companion',items:'Tipos de artículos observados',marketPending:'Integración del mercado pendiente',details:'Ver detalles'},
 'zh-Hans':{dashboard:'概览',hunt:'狩猎分析',inventory:'背包',market:'RMT',navigation:'面板分区',items:'已观察到的物品种类',marketPending:'市场集成待完成',details:'查看详情'}
}
export function companionLayoutText(locale:Locale,key:Key|'automation'|'simulator'):string{return key==='simulator'?simulatorText(locale,'title'):key==='automation'?nativeAutomationText(locale,'title'):labels[locale][key]}
export type CompanionSection='dashboard'|'hunt'|'inventory'|'market'|'automation'|'simulator'
export function companionSections(version:number):readonly CompanionSection[]{return version>=9?['dashboard','hunt','inventory','market','automation','simulator']:version>=7?['dashboard','hunt','inventory','market','automation']:version>=2?['dashboard','hunt','inventory','market']:['dashboard','hunt']}
