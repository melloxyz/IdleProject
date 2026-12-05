import { app, shell, autoUpdater as electronAutoUpdater } from 'electron'
import electronUpdater from 'electron-updater'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { allowClose } from './appSession'
import { UpdateController } from '@shared/updateController'
import { ManualUpdateController } from '@shared/manualUpdateController'
import { manualArtifact, updaterDisabledReason, validateNativeManifest, type UpdateCandidate } from '@shared/updatePolicy'
import type { UpdateCommand, UpdateStatus } from '@shared/updateStatus'
import { discoverManualUpdate, discoverUpdate, verifyDownloadedInstaller } from './updateFeed'
import { recordDiagnostic } from './diagnostics'
import { updateDiagnostic } from '@shared/diagnosticCodes'

const CHECK_INTERVAL = 6 * 60 * 60 * 1000
// Native installation requires separately approved publisher trust; read-only discovery is independent.
const productionTrustApproved: boolean = false
let controller: UpdateController | null = null
let manual: ManualUpdateController | null = null
let status: UpdateStatus = { phase: 'disabled', reason: 'development' }
let started = false
let interval: ReturnType<typeof setInterval> | undefined
let installTimeout: ReturnType<typeof setTimeout> | undefined

// Only a packaged, reviewed publisher configuration can activate native updates.
// The unsigned baseline intentionally ships without app-update.yml (publish: null).
function hasApprovedConfig(): boolean {
  if (!productionTrustApproved) return false
  try {
    const config: unknown = JSON.parse(readFileSync(join(process.resourcesPath, 'app-update.yml'), 'utf8'))
    if (!config || typeof config !== 'object' || Array.isArray(config)) return false
    const value = config as Record<string, unknown>
    return value.updaterCacheDirName === 'idleproject-updater' &&
      Array.isArray(value.publisherName) && value.publisherName.length > 0 &&
      value.publisherName.every(name => typeof name === 'string' && name.trim().length > 0)
  } catch { return false }
}
export function getUpdateStatus(): UpdateStatus { return status }
export function startUpdater(options: {
  isPackaged: boolean
  platform: NodeJS.Platform
  arch: string
  portable: boolean
  verifying: boolean
  send: (next: UpdateStatus) => void
  persist: () => Promise<void>
  resume: () => void
  onQuitForUpdate: () => void
}): void {
  if (started) return
  started = true
  const publish = (next: UpdateStatus) => {
    status = next
    options.send(next)
    const diagnostic = updateDiagnostic(next)
    if (diagnostic) recordDiagnostic(diagnostic)
  }
  const reason = updaterDisabledReason({ ...options, configured: hasApprovedConfig() })
  if (reason) {
    const target = manualArtifact(options)
    if (reason === 'development' || !target) { publish({ phase: 'disabled', reason }); return }
    const service = new ManualUpdateController(
      () => discoverManualUpdate(app.getVersion(), target),
      url => shell.openExternal(url),
      publish
    )
    manual = service
    publish(service.status)
    void service.command('check')
    interval = setInterval(() => {
      if (['idle', 'current', 'manual-available', 'error'].includes(service.status.phase)) void service.command('check')
    }, CHECK_INTERVAL)
    interval.unref()
    app.once('will-quit', () => { if (interval) clearInterval(interval) })
    return
  }

  const updater = electronUpdater.autoUpdater
  updater.autoDownload = false
  updater.autoInstallOnAppQuit = false
  updater.disableWebInstaller = true
  updater.allowDowngrade = false
  updater.logger = null
  let activeCandidate: UpdateCandidate | null = null
  let installer: string | null = null
  let progress: ((percent: number) => void) | null = null

  updater.on('download-progress', value => progress?.(value.percent))
  updater.on('error', () => {
    if (installTimeout && controller?.status.phase === 'installing') {
      clearTimeout(installTimeout)
      installTimeout = undefined
      controller.installationFailed()
    }
  })
  electronAutoUpdater.on('before-quit-for-update', () => {
    if (controller?.status.phase !== 'installing') return
    if (installTimeout) clearTimeout(installTimeout)
    installTimeout = undefined
    allowClose()
    options.onQuitForUpdate()
  })
  controller = new UpdateController({
    check: async () => {
      activeCandidate = null
      installer = null
      const candidate = await discoverUpdate(app.getVersion())
      if (!candidate) return null
      const channel = candidate.channel === 'stable' ? 'latest' : 'prerelease'
      updater.setFeedURL({ provider: 'generic', url: candidate.url, channel })
      updater.channel = channel
      updater.allowPrerelease = candidate.channel === 'prerelease'
      updater.allowDowngrade = false // The channel setter implicitly enables downgrades.
      const result = await updater.checkForUpdates()
      if (!result?.isUpdateAvailable || !validateNativeManifest(result.updateInfo, candidate)) throw new Error('Updater candidate mismatch')
      activeCandidate = candidate
      return candidate
    },
    download: async (candidate, report, signal) => {
      if (candidate !== activeCandidate) throw new Error('Unexpected candidate')
      const token = new electronUpdater.CancellationToken()
      const cancel = () => token.cancel()
      signal.addEventListener('abort', cancel, { once: true })
      progress = report
      installer = null
      try {
        signal.throwIfAborted()
        const paths = await updater.downloadUpdate(token)
        signal.throwIfAborted()
        if (paths.length !== 1) throw new Error('Unexpected downloaded files')
        await verifyDownloadedInstaller(paths[0], candidate)
        signal.throwIfAborted()
        installer = paths[0]
      } finally {
        signal.removeEventListener('abort', cancel)
        progress = null
      }
    },
    prepare: async () => {
      if (!installer || !activeCandidate) throw new Error('Missing verified installer')
      await verifyDownloadedInstaller(installer, activeCandidate)
      await options.persist()
    },
    install: () => {
      installTimeout = setTimeout(() => controller?.installationFailed(), 15_000)
      updater.quitAndInstall(false, true)
    },
    resume: () => {
      clearTimeout(installTimeout)
      installTimeout = undefined
      options.resume()
    }
  }, publish)
  publish(controller.status)
  void controller.command('check')
  interval = setInterval(() => {
    if (controller && ['idle', 'current'].includes(controller.status.phase)) void controller.command('check')
  }, CHECK_INTERVAL)
  interval.unref()
  app.once('will-quit', () => {
    if (interval) clearInterval(interval)
    if (installTimeout) clearTimeout(installTimeout)
    installTimeout = undefined
  })
}

export async function handleUpdateCommand(command: UpdateCommand): Promise<void> {
  if (manual) await manual.command(command)
  else await controller?.command(command)
}
