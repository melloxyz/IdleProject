import { initialHubView, nextHubView } from './hubView'

export type AppPage = 'catalog' | 'mods' | 'performance' | 'game'
export type ModsSection = 'marketplace' | 'installed' | 'updates' | 'developer'
type Tab = { id: string; archived: boolean }

export const isGamePage = (page: AppPage) => page === 'game'
export function initialPage(tabs: readonly Tab[]): AppPage {
  return initialHubView(tabs) ? 'catalog' : 'game'
}
export function requestedPage(page: AppPage, tabs: readonly Tab[]): AppPage {
  return page === 'game' && initialHubView(tabs) ? 'catalog' : page
}
export function nextPage(page: AppPage, previous: string | null, active: string | null, tabs: readonly Tab[]): AppPage {
  if (page === 'performance') return active !== previous && tabs.some(tab => tab.id === active && !tab.archived) ? 'game' : 'performance'
  if (page === 'mods' && initialHubView(tabs)) return 'mods'
  return nextHubView(!isGamePage(page), previous, active, tabs)
    ? page === 'mods' ? 'mods' : 'catalog'
    : 'game'
}

export function returnFromAppPage(page: AppPage, active: string | null, tabs: readonly Tab[]): AppPage {
  if (page === 'game') return page
  if (page === 'performance') return tabs.some(tab => tab.id === active && !tab.archived) ? 'game' : 'catalog'
  return initialHubView(tabs) ? page : 'game'
}