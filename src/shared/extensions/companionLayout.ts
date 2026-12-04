import type { Locale } from '../types'
const en={dashboard:'Overview',hunt:'Hunt Analyzer',inventory:'Inventory',market:'RMT',navigation:'Companion sections',items:'Item types observed',marketPending:'Market integration pending',details:'View details'}
type Key=keyof typeof en
const labels:Record<Locale,Record<Key,string>>={
 en,
 pt:{dashboard:'Dashboard',hunt:'Hunt Analyzer',inventory:'Inventário',market:'RMT',navigation:'Seções do Companion',items:'Tipos de itens observados',marketPending:'Integração do mercado pendente',details:'Ver detalhes'},
 es:{dashboard:'Resumen',hunt:'Hunt Analyzer',inventory:'Inventario',market:'RMT',navigation:'Secciones de Companion',items:'Tipos de artículos observados',marketPending:'Integración del mercado pendiente',details:'Ver detalles'},
 'zh-Hans':{dashboard:'概览',hunt:'狩猎分析',inventory:'背包',market:'RMT',navigation:'面板分区',items:'已观察到的物品种类',marketPending:'市场集成待完成',details:'查看详情'}
}
export function companionLayoutText(locale:Locale,key:Key):string{return labels[locale][key]}
export type CompanionSection='dashboard'|'hunt'|'inventory'|'market'
export function companionSections(version:number):readonly CompanionSection[]{return version>=2?['dashboard','hunt','inventory','market']:['dashboard','hunt']}
