import type { Locale } from '../types'
const en={consent:'Read displayed data every 1 or 5 seconds while the panel is open. Permission is saved for this account and package version; you can revoke it at any time.',auto:'Automatic refresh',pause:'Pause automatic refresh',resume:'Resume automatic refresh',retry:'Check session',sample:'Sample data only',locked:'Allow access to start live monitoring.',frequency:'Refresh frequency',fast:'1 second (real-time)',economy:'5 seconds (economy)'}
type Key=keyof typeof en
const labels:Record<Locale,Record<Key,string>>={
 en,
 pt:{consent:'Ler os dados exibidos a cada 1 ou 5 segundos enquanto o painel estiver aberto. A permissão fica salva para esta conta e versão do pacote; você pode revogá-la a qualquer momento.',auto:'Atualização automática',pause:'Pausar atualização automática',resume:'Retomar atualização automática',retry:'Verificar sessão',sample:'Somente dados fictícios',locked:'Permita o acesso para iniciar o monitoramento.',frequency:'Frequência de atualização',fast:'1 segundo (tempo real)',economy:'5 segundos (economia)'},
 es:{consent:'Leer los datos mostrados cada 1 o 5 segundos mientras el panel esté abierto. El permiso se guarda para esta cuenta y versión del paquete; puedes revocarlo en cualquier momento.',auto:'Actualización automática',pause:'Pausar actualización automática',resume:'Reanudar actualización automática',retry:'Comprobar sesión',sample:'Solo datos ficticios',locked:'Permite el acceso para iniciar el seguimiento.',frequency:'Frecuencia de actualización',fast:'1 segundo (tiempo real)',economy:'5 segundos (ahorro)'},
 'zh-Hans':{consent:'面板打开时每1或5秒读取显示的数据。权限按账户和扩展版本保存，可随时撤销。',auto:'自动刷新',pause:'暂停自动刷新',resume:'恢复自动刷新',retry:'检查会话',sample:'仅示例数据',locked:'允许访问以开始监控。',frequency:'刷新频率',fast:'1秒（实时）',economy:'5秒（省电）'}
}
export function liveText(locale:Locale,key:Key):string{return labels[locale][key]}
