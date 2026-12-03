import type { Locale } from '../types'
import type { GameCatalog } from './types'
import { searchCatalog } from './search'

type Tab = { id: string; archived: boolean }
export function initialHubView(tabs: readonly Tab[]): boolean {
  return !tabs.some(tab => !tab.archived)
}
export function nextHubView(hub: boolean, previous: string | null, active: string | null, tabs: readonly Tab[]): boolean {
  if (initialHubView(tabs)) return true
  return hub && (active === previous || !tabs.some(tab => tab.id === active && !tab.archived))
}
export function catalogSections(catalog: GameCatalog, locale: Locale, query: string, category: string) {
  const all = searchCatalog(catalog, locale, query, category || undefined)
  return { all, featured: all.filter(entry => entry.featuredOrder !== undefined) }
}
export function hubCategoryKeys(catalog: GameCatalog): string[] {
  return [...new Set(catalog.entries.filter(entry => entry.enabled).flatMap(entry => entry.categories))].sort()
}
const messages = {
  "en": {
    "title": "Games Hub",
    "subtitle": "Discover browser games for your workspace.",
    "manual": "Add by URL",
    "search": "Search games",
    "featured": "Featured",
    "all": "All games",
    "empty": "The curated catalog is empty for now.",
    "noResults": "No games match your filters.",
    "refresh": "Refresh catalog",
    "added": "Added",
    "archived": "Archived",
    "details": "Game details",
    "source": "Sources",
    "reviewed": "Reviewed",
    "referral": "Optional referral",
    "loading": "Loading catalog…",
    "error": "Could not refresh. Showing available games.",
    "clear": "Clear filters",
    "back": "Back to games",
    "noAccount": "No game selected",
    "filter": "Category",
    "categoryAll": "All categories",
    "catalogUnavailable": "Catalog unavailable. You can still add a game by URL.",
    "later": "Adding catalog games will be available in a later update.",
    "official": "Official URL",
    "checking": "Checking for updates…",
    "ready": "Catalog available",
    "revision": "Revision",
    "return": "Return to game",
    "closeDetails": "Close details",
    "background": "Running accounts remain active in the background.",
    "manualHint": "You can add any supported web game manually.",
    "namePlaceholder": "Game name"
  },
  "pt": {
    "title": "Games Hub",
    "subtitle": "Descubra jogos de navegador para seu workspace.",
    "manual": "Adicionar por URL",
    "search": "Buscar jogos",
    "featured": "Destaques",
    "all": "Todos os jogos",
    "empty": "O catálogo curado ainda está vazio.",
    "noResults": "Nenhum jogo corresponde aos filtros.",
    "refresh": "Atualizar catálogo",
    "added": "Adicionado",
    "archived": "Arquivado",
    "details": "Detalhes do jogo",
    "source": "Fontes",
    "reviewed": "Revisado",
    "referral": "Indicação opcional",
    "loading": "Carregando catálogo…",
    "error": "Não foi possível atualizar. Mostrando os jogos disponíveis.",
    "clear": "Limpar filtros",
    "back": "Voltar aos jogos",
    "noAccount": "Nenhum jogo selecionado",
    "filter": "Categoria",
    "categoryAll": "Todas as categorias",
    "catalogUnavailable": "Catálogo indisponível. Você ainda pode adicionar um jogo por URL.",
    "later": "A adição de jogos do catálogo estará disponível em uma atualização futura.",
    "official": "URL oficial",
    "checking": "Verificando atualizações…",
    "ready": "Catálogo disponível",
    "revision": "Revisão",
    "return": "Voltar ao jogo",
    "closeDetails": "Fechar detalhes",
    "background": "As contas em execução continuam ativas em segundo plano.",
    "manualHint": "Você pode adicionar manualmente qualquer jogo web compatível.",
    "namePlaceholder": "Nome do jogo"
  },
  "es": {
    "title": "Games Hub",
    "subtitle": "Descubre juegos de navegador para tu espacio de trabajo.",
    "manual": "Añadir por URL",
    "search": "Buscar juegos",
    "featured": "Destacados",
    "all": "Todos los juegos",
    "empty": "El catálogo seleccionado aún está vacío.",
    "noResults": "Ningún juego coincide con los filtros.",
    "refresh": "Actualizar catálogo",
    "added": "Añadido",
    "archived": "Archivado",
    "details": "Detalles del juego",
    "source": "Fuentes",
    "reviewed": "Revisado",
    "referral": "Referido opcional",
    "loading": "Cargando catálogo…",
    "error": "No se pudo actualizar. Se muestran los juegos disponibles.",
    "clear": "Limpiar filtros",
    "back": "Volver a los juegos",
    "noAccount": "Ningún juego seleccionado",
    "filter": "Categoría",
    "categoryAll": "Todas las categorías",
    "catalogUnavailable": "Catálogo no disponible. Puedes añadir un juego por URL.",
    "later": "La incorporación de juegos del catálogo estará disponible en una actualización futura.",
    "official": "URL oficial",
    "checking": "Buscando actualizaciones…",
    "ready": "Catálogo disponible",
    "revision": "Revisión",
    "return": "Volver al juego",
    "closeDetails": "Cerrar detalles",
    "background": "Las cuentas en ejecución siguen activas en segundo plano.",
    "manualHint": "Puedes añadir manualmente cualquier juego web compatible.",
    "namePlaceholder": "Nombre del juego"
  },
  "zh-Hans": {
    "title": "游戏中心",
    "subtitle": "发现适合工作区的网页游戏。",
    "manual": "通过网址添加",
    "search": "搜索游戏",
    "featured": "精选",
    "all": "全部游戏",
    "empty": "精选目录暂时为空。",
    "noResults": "没有符合筛选条件的游戏。",
    "refresh": "刷新目录",
    "added": "已添加",
    "archived": "已归档",
    "details": "游戏详情",
    "source": "来源",
    "reviewed": "审核日期",
    "referral": "可选推荐链接",
    "loading": "正在加载目录…",
    "error": "刷新失败，显示可用游戏。",
    "clear": "清除筛选",
    "back": "返回游戏列表",
    "noAccount": "未选择游戏",
    "filter": "分类",
    "categoryAll": "全部分类",
    "catalogUnavailable": "目录不可用，仍可通过网址添加游戏。",
    "later": "从目录添加游戏将在后续版本提供。",
    "official": "官方网址",
    "checking": "正在检查更新…",
    "ready": "目录可用",
    "revision": "修订版本",
    "return": "返回游戏",
    "closeDetails": "关闭详情",
    "background": "运行中的账号在后台保持活动。",
    "manualHint": "可以手动添加兼容的网页游戏。",
    "namePlaceholder": "游戏名称"
  }
} as const
export type HubKey = keyof typeof messages.en
export function hubText(locale: Locale, key: HubKey): string { return messages[locale][key] }
