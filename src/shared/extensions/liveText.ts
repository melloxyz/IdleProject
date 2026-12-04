import type { Locale } from '../types'
const en={consent:'Read displayed data every five seconds while the panel is open. Your permission is saved for this account; reading stops when the panel closes. You can revoke it at any time.',auto:'Automatic refresh every 5 seconds',pause:'Pause automatic refresh',resume:'Resume automatic refresh',retry:'Check session',sample:'Sample data only',locked:'Allow access to start live monitoring.'}
type Key=keyof typeof en
const labels:Record<Locale,Record<Key,string>>={
 en,
 pt:{consent:'Ler os dados exibidos a cada cinco segundos enquanto o painel estiver aberto. Sua permissão fica salva nesta conta; a leitura para ao fechar o painel. Você pode revogá-la a qualquer momento.',auto:'Atualização automática a cada 5 segundos',pause:'Pausar atualização automática',resume:'Retomar atualização automática',retry:'Verificar sessão',sample:'Somente dados fictícios',locked:'Permita o acesso para iniciar o monitoramento.'},
 es:{consent:'Leer los datos mostrados cada cinco segundos mientras el panel esté abierto. El permiso se guarda para esta cuenta; la lectura se detiene al cerrar el panel. Puedes revocarlo en cualquier momento.',auto:'Actualización automática cada 5 segundos',pause:'Pausar actualización automática',resume:'Reanudar actualización automática',retry:'Comprobar sesión',sample:'Solo datos ficticios',locked:'Permite el acceso para iniciar el seguimiento.'},
 'zh-Hans':{consent:'面板打开时每五秒读取显示的数据。权限按账户保存，关闭面板时停止读取。您可以随时撤销权限。',auto:'每5秒自动刷新',pause:'暂停自动刷新',resume:'恢复自动刷新',retry:'检查会话',sample:'仅示例数据',locked:'允许访问以开始监控。'}
}
export function liveText(locale:Locale,key:Key):string{return labels[locale][key]}
