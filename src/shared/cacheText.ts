import type { Locale } from './types'
const en = {
  title:'Cache maintenance', note:'HTTP cache only, for closed idle accounts. Does not clear cookies or stored sign-in data. The next load may be slower.',
  scan:'Measure page', scanNote:'Only accounts opened in this app run can be measured. Active or uncertain sessions are excluded.',
  empty:'No accounts', account:'Account / game', size:'HTTP cache', state:'State', measured:'Measured', active:'Active', busy:'Busy', unavailable:'Unavailable',
  previous:'Previous', next:'Next', review:'Review selection', confirm:'Confirm cleanup', cancel:'Cancel', cancelRemaining:'Cancel remaining',
  reviewed:'Review exact accounts and approximate cache sizes. This does not free RAM.', dialogTitle:'Clear HTTP caché?', dialogDetail:'Only the listed closed account caches will be cleared. Cookies and stored sign-in data are not cleared. This cannot be undone; normal navigation rebuilds cache.',
  cleaning:'Maintenance in progress', failed:'Failed (effect unknown)', cleared:'Cleared', skipped:'Skipped', canceled:'Canceled / not attempted',
  stale:'Selection expired or changed. Measure and review again.', error:'Maintenance unavailable. Try again after other operations finish.',
  before:'Before', after:'After', delta:'Observed cache decrease', select:'Select', noMeasure:'Not measured', result:'Results', wait:'Wait for the current native operation to finish.'
}
type CacheTextKey=keyof typeof en
const pt:Record<CacheTextKey,string>={
  title:'Manutenção de cache',note:'Somente cache HTTP de contas fechadas e ociosas. Não limpa cookies nem dados de login. O próximo carregamento pode ser mais lento.',
  scan:'Medir página',scanNote:'Somente contas abertas nesta execução podem ser medidas. Sessões ativas ou incertas são excluidas.',
  empty:'Nenhuma conta',account:'Conta / jogo',size:'Cache HTTP',state:'Estado',measured:'Medido',active:'Ativa',busy:'Ocupada',unavailable:'Indisponível',
  previous:'Anterior',next:'Próxima',review:'Revisar seleção',confirm:'Confirmar limpeza',cancel:'Cancelar',cancelRemaining:'Cancelar restantes',
  reviewed:'Revise as contas e os tamanhos aproximados. Isto não libera RAM.',dialogTitle:'Limpar cache HTTP?',dialogDetail:'Somente o cache das contas fechadas listadas será limpo. Cookies e dados de login não seráo apagados. A limpeza não pode ser desfeita; a navegação normal recria o cache.',
  cleaning:'Manutenção em andamento',failed:'Falhou (efeito desconhecido)',cleared:'Limpo',skipped:'Ignorado',canceled:'Cancelado / não iniciado',
  stale:'Seleção expirada ou alterada. Meça e revise novamente.',error:'Manutenção indisponivel. Tente novamente após outras operações.',
  before:'Antes',after:'Depois',delta:'Redução observada do cache',select:'Selecionar',noMeasure:'Não medido',result:'Resultados',wait:'Aguarde a operação nativa atual terminar.'
}
const es:Record<CacheTextKey,string>={
  title:'Mantenimiento de cache',note:'Solo cache HTTP de cuentas cerradas e inactivas. No elimina cookies ni datos de inicio de sesión. La siguiente carga puede ser más lenta.',
  scan:'Medir página',scanNote:'Solo se pueden medir cuentas abiertas en esta ejecucion. Se excluyen sesiónes activas o inciertas.',
  empty:'Sin cuentas',account:'Cuenta / juego',size:'Cache HTTP',state:'Estado',measured:'Medido',active:'Activa',busy:'Ocupada',unavailable:'No disponible',
  previous:'Anterior',next:'Siguiente',review:'Revisar selección',confirm:'Confirmar limpieza',cancel:'Cancelar',cancelRemaining:'Cancelar restantes',
  reviewed:'Revise las cuentas y los tamaños aproximados. Esto no libera RAM.',dialogTitle:'Limpiar cache HTTP?',dialogDetail:'Solo se limpiará la cache de las cuentas cerradas listadas. No se eliminan cookies ni datos de inicio de sesión. No se puede deshacer; la navegación normal reconstruye la cache.',
  cleaning:'Mantenimiento en curso',failed:'Falló (efecto desconocido)',cleared:'Limpiado',skipped:'Omitido',canceled:'Cancelado / no iniciado',
  stale:'Selección caducada o modificada. Mida y revise de nuevo.',error:'Mantenimiento no disponible. Intente después de otras operaciónes.',
  before:'Antes',after:'Después',delta:'Reducción observada de cache',select:'Selecciónar',noMeasure:'No medido',result:'Resultados',wait:'Espere a que termine la operación nativa actual.'
}
const zh:Record<CacheTextKey,string>={
  title:'缓存维护',note:'仅清理已关闭且空闲账号的 HTTP 缓存。不清除 Cookie 或登录数据。下次加载可能较慢。',
  scan:'测量本页',scanNote:'仅能测量本次运行中打开过的账号。排除活动或不确定的会话。',
  empty:'无账号',account:'账号 / 游戏',size:'HTTP 缓存',state:'状态',measured:'已测量',active:'活动',busy:'忙碌',unavailable:'不可用',
  previous:'上一页',next:'下一页',review:'审核选择',confirm:'确认清理',cancel:'取消',cancelRemaining:'取消剩余操作',
  reviewed:'核对账号及估计缓存大小。此操作不会释放 RAM。',dialogTitle:'清理 HTTP 缓存？',dialogDetail:'仅清理列出的已关闭账号的缓存。不删除 Cookie 或登录数据。无法撤销；正常浏览会重新建立缓存。',
  cleaning:'正在维护',failed:'失败（影响未知）',cleared:'已清理',skipped:'已跳过',canceled:'已取消 / 未开始',
  stale:'选择已过期或更改。请重新测量和审核。',error:'维护不可用。请等待其他操作完成后重试。',
  before:'之前',after:'之后',delta:'观察到的缓存减少量',select:'选择',noMeasure:'未测量',result:'结果',wait:'请等待当前原生操作完成。'
}
export function cacheText(locale:Locale,key:CacheTextKey):string {
  return (locale==='pt'?pt:locale==='es'?es:locale==='zh-Hans'?zh:en)[key]
}
