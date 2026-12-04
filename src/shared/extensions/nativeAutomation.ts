import type {Locale} from '../types'
export const NATIVE_AUTOMATION_KEYS=['captureUntilCaught','continuousCapture','autoRevive','autoPotion','returnToHunt'] as const
export type NativeAutomationKey=typeof NATIVE_AUTOMATION_KEYS[number]
export type NativeAutomation=Readonly<Record<NativeAutomationKey,boolean>>
const en={title:'Automation',captureUntilCaught:'Capture until caught',continuousCapture:'Continuous capture',autoRevive:'Auto Revive',autoPotion:'Auto Potion',returnToHunt:'Return to Hunt',on:'On',off:'Off',unknown:'Unavailable',vip:'VIP',notice:'Observed native settings, read-only. Changes and VIP eligibility are not verified here.',consent:'Also read the five displayed native automation settings. No changes to game settings.'}
type Key=keyof typeof en
const labels:Record<Locale,Record<Key,string>>={
 en,
 pt:{title:'Automação',captureUntilCaught:'Capturar até conseguir',continuousCapture:'Captura contínua',autoRevive:'Auto Revive',autoPotion:'Auto Potion',returnToHunt:'Retornar à Hunt',on:'Ativo',off:'Inativo',unknown:'Indisponível',vip:'VIP',notice:'Configurações nativas observadas, somente leitura. Alterações e elegibilidade VIP não são verificadas aqui.',consent:'Também ler as cinco configurações de automação nativas exibidas. Sem alterar configurações do jogo.'},
 es:{title:'Automatización',captureUntilCaught:'Capturar hasta conseguirlo',continuousCapture:'Captura continua',autoRevive:'Auto Revive',autoPotion:'Auto Potion',returnToHunt:'Volver a la caza',on:'Activo',off:'Inactivo',unknown:'No disponible',vip:'VIP',notice:'Configuración nativa observada, solo lectura. No se verifican cambios ni elegibilidad VIP.',consent:'Leer también las cinco opciones nativas de automatización mostradas. Sin cambiar la configuración del juego.'},
 'zh-Hans':{title:'自动化',captureUntilCaught:'捕获直至成功',continuousCapture:'连续捕获',autoRevive:'自动复活',autoPotion:'自动药水',returnToHunt:'返回狩猎',on:'开启',off:'关闭',unknown:'不可用',vip:'VIP',notice:'仅观察游戏原生设置。此处不验证设置变更或 VIP 资格。',consent:'同时读取五项显示的原生自动化设置。不修改游戏设置。'}
}
export function nativeAutomationText(locale:Locale,key:Key):string{return labels[locale][key]}
