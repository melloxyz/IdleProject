import type { BrowserWindow, Session, WebContents } from 'electron'
import { allowsGamePermission, isGameNavigation } from '@shared/security'

/** All web sessions explicitly deny device access and sensitive permissions. */
export function configureSessionPolicy(ses: Session, game: boolean): void {
  ses.setPermissionCheckHandler((contents, permission, origin, details) =>
    game && contents !== null && allowsGamePermission(permission, details.requestingUrl ?? origin, details.isMainFrame))
  ses.setPermissionRequestHandler((_contents, permission, callback, details) =>
    callback(game && allowsGamePermission(permission, details.requestingUrl, details.isMainFrame)))
  ses.setDevicePermissionHandler(() => false)
  ses.setDisplayMediaRequestHandler((_request, callback) => callback({}))
}

/** Apply to game views and recursively to their popups, never to the privileged shell. */
export function configureGameContents(
  contents: WebContents,
  title: string,
  parent: () => BrowserWindow | null,
  allow: (target: WebContents, url: string, opening?: boolean) => boolean,
  popup = false
): void {
  contents.on('will-frame-navigate', (event) => {
    if (!isGameNavigation(event.url, popup, !event.isMainFrame) || (event.isMainFrame && !allow(contents, event.url))) event.preventDefault()
  })
  contents.on('will-redirect', (event) => {
    if (!isGameNavigation(event.url, popup, !event.isMainFrame) || (event.isMainFrame && !allow(contents, event.url))) event.preventDefault()
  })
  contents.on('will-attach-webview', (event) => event.preventDefault())
  contents.setWindowOpenHandler((details) => {
    if (!isGameNavigation(details.url, true) || !allow(contents, details.url, true)) return { action: 'deny' }
    return {
      action: 'allow',
      overrideBrowserWindowOptions: {
        parent: parent() ?? undefined,
        title,
        webPreferences: {
          session: contents.session,
          sandbox: true,
          nodeIntegration: false,
          nodeIntegrationInSubFrames: false,
          contextIsolation: true,
          webSecurity: true,
          allowRunningInsecureContent: false,
          webviewTag: false,
          backgroundThrottling: false
        }
      }
    }
  })
  contents.on('did-create-window', (window, details) => {
    if (!allow(window.webContents, details.url)) {
      window.destroy()
      return
    }
    configureGameContents(window.webContents, title, parent, allow, true)
    const close = () => { if (!window.isDestroyed()) window.destroy() }
    contents.once('destroyed', close)
    window.once('closed', () => contents.removeListener('destroyed', close))
  })
}
