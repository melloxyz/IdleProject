import type { Account, WorkspaceSnapshot } from './types'

type GamePolicy = Readonly<{
  host: string
  name: string
  terms: string
  limit: number
  accountLimit?: number
  singlePage: boolean
}>

const games: readonly GamePolicy[] = [
  { host: 'pokeidle.io', name: 'PokeIdle.io', terms: 'https://pokeidle.io/termos', limit: 4, accountLimit: 4, singlePage: false },
  { host: 'pokeafk.io', name: 'pokeAFK.io', terms: 'https://pokeafk.io/termos#conduta', limit: 4, accountLimit: 4, singlePage: true },
  { host: 'idlepokemoon.com.br', name: 'Idle Poke Moon', terms: 'https://idlepokemoon.com.br/termos', limit: 3, singlePage: false }
]

export function gameAccountPolicy(url: string): GamePolicy | undefined {
  try {
    const { protocol, hostname } = new URL(url)
    if (protocol !== 'https:' && protocol !== 'http:') return
    const host = hostname.replace(/\.$/, '')
    return games.find(game => host === game.host || host === `www.${game.host}`)
  } catch {
    return undefined
  }
}

export class GameAccountLimit extends Error {
  constructor(readonly game: GamePolicy, readonly count: number, readonly kind: 'accounts' | 'sessions' | 'page') {
    super('Game account policy limit reached')
  }

  get limit(): number {
    if (this.kind === 'page') return 1
    return this.kind === 'accounts' ? this.game.accountLimit ?? this.game.limit : this.game.limit
  }
}

export function checkConfiguredAccounts(snapshot: WorkspaceSnapshot, account?: Account): void {
  const tabs = new Map(snapshot.tabs.map(tab => [tab.id, gameAccountPolicy(tab.baseUrl)]))
  const belongsTo = (item: Account, game: GamePolicy) =>
    tabs.get(item.tabId) === game || gameAccountPolicy(item.homeUrl) === game || gameAccountPolicy(item.url) === game

  for (const game of games) {
    if (game.accountLimit === undefined) continue
    const original = account && snapshot.accounts[account.id]
    if (account && (!belongsTo(account, game) || (original && belongsTo(original, game)))) continue
    const count = Object.values(snapshot.accounts).filter(item => item.id !== account?.id && belongsTo(item, game)).length
    if (count + Number(Boolean(account)) > game.accountLimit) throw new GameAccountLimit(game, count, 'accounts')
  }
}

type Page = { accountId: string; current?: string; pending?: string }

export class GameSessionLimits {
  private readonly pages = new Map<number, Page>()

  check(accountId: string, pageId: number, url: string): void {
    const game = gameAccountPolicy(url)
    if (!game) return
    const accounts = new Set<string>()
    for (const [id, page] of this.pages) {
      if (id === pageId) continue
      if (gameAccountPolicy(page.current ?? '') !== game && gameAccountPolicy(page.pending ?? '') !== game) continue
      if (game.singlePage && page.accountId === accountId) throw new GameAccountLimit(game, 1, 'page')
      accounts.add(page.accountId)
    }
    if (!accounts.has(accountId) && accounts.size >= game.limit) throw new GameAccountLimit(game, accounts.size, 'sessions')
  }

  reserve(accountId: string, pageId: number, url: string): void {
    this.check(accountId, pageId, url)
    this.pages.set(pageId, { accountId, current: this.pages.get(pageId)?.current, pending: url })
  }

  commit(accountId: string, pageId: number, url: string): void {
    this.pages.set(pageId, { accountId, current: url })
  }

  stop(pageId: number): void {
    const page = this.pages.get(pageId)
    if (page) page.pending = undefined
  }

  release(pageId: number): void {
    this.pages.delete(pageId)
  }
}
