import { webContents, type Session, type WebContents } from 'electron'
import { GameAccountLimit, GameSessionLimits, gameAccountPolicy } from '@shared/gameAccountPolicy'

const limits = new GameSessionLimits()
const observed = new WeakSet<WebContents>()
const configured = new WeakSet<Session>()

function observe(accountId: string, contents: WebContents): void {
  if (observed.has(contents)) return
  observed.add(contents)
  const id = contents.id
  contents.on('did-navigate', (_event, url) => limits.commit(accountId, id, url))
  contents.on('did-stop-loading', () => limits.stop(id))
  contents.on('render-process-gone', () => limits.release(id))
  contents.once('destroyed', () => limits.release(id))
}

export function guardGameSession(
  accountId: string,
  contents: WebContents,
  onLimit: (error: GameAccountLimit) => void
): (target: WebContents, url: string, opening?: boolean) => boolean {
  const allow = (target: WebContents, url: string, opening = false) => {
    try {
      if (opening) limits.check(accountId, -1, url)
      else {
        observe(accountId, target)
        limits.reserve(accountId, target.id, url)
      }
      return true
    } catch (error) {
      if (!(error instanceof GameAccountLimit)) throw error
      onLimit(error)
      return false
    }
  }

  observe(accountId, contents)
  const session = contents.session
  if (!configured.has(session)) {
    configured.add(session)
    // Browser-initiated and new-window requests can precede the window's JS listeners.
    session.webRequest.onBeforeRequest((details, callback) => {
      if (details.resourceType !== 'mainFrame' || !gameAccountPolicy(details.url)) return callback({})
      const target = details.webContentsId === undefined ? undefined : webContents.fromId(details.webContentsId)
      callback({ cancel: !target || !allow(target, details.url) })
    })
  }
  return allow
}

export function reserveGameSession(accountId: string, contents: WebContents, url: string): void {
  limits.reserve(accountId, contents.id, url)
}

export function checkGameSession(accountId: string, url: string): void {
  limits.check(accountId, -1, url)
}
