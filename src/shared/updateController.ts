import type { UpdateCandidate } from './updatePolicy'
import { updateActions, type UpdateCommand, type UpdateStatus } from './updateStatus'

export interface UpdateTransport {
  check: () => Promise<UpdateCandidate | null>
  download: (candidate: UpdateCandidate, progress: (percent: number) => void, signal: AbortSignal) => Promise<void>
  prepare: () => Promise<void>
  install: () => void
  resume: () => void
}

export class UpdateController {
  private state: UpdateStatus = { phase: 'idle' }
  private candidate: UpdateCandidate | null = null
  private downloaded = false
  private busy = false
  private downloadAbort: AbortController | null = null
  constructor(private readonly transport: UpdateTransport, private readonly publish: (status: UpdateStatus) => void) {}
  get status(): UpdateStatus { return this.state }
  private set(status: UpdateStatus): void { this.state = status; this.publish(status) }
  private details() {
    if (!this.candidate) throw new Error('Missing update candidate')
    return { version: this.candidate.version, notes: this.candidate.notes }
  }
  installationFailed(): void {
    if (this.state.phase !== 'installing') return
    this.transport.resume()
    this.set({ phase: 'error', retry: 'apply', version: this.candidate?.version })
  }
  async command(command: UpdateCommand): Promise<void> {
    if (command === 'cancel') {
      if (this.state.phase === 'downloading' && this.downloadAbort) {
        this.set({ phase: 'cancelling', ...this.details() })
        this.downloadAbort.abort()
      }
      return
    }
    if (this.busy || !updateActions(this.state).includes(command)) return
    if (command === 'later') {
      this.set({ phase: 'later', ...this.details(), downloaded: this.downloaded })
      return
    }
    const operation = command === 'retry' && this.state.phase === 'error' ? this.state.retry : command
    if (operation !== 'check' && operation !== 'download' && operation !== 'apply') return
    this.busy = true
    try {
      if (operation === 'check') {
        this.candidate = null
        this.downloaded = false
        this.set({ phase: 'checking' })
        this.candidate = await this.transport.check()
        this.set(this.candidate ? { phase: 'available', ...this.details() } : { phase: 'current' })
      } else if (operation === 'download' && this.candidate && !this.downloaded) {
        const abort = new AbortController()
        this.downloadAbort = abort
        this.set({ phase: 'downloading', ...this.details(), percent: 0 })
        let percent = 0
        try {
          await this.transport.download(this.candidate, value => {
            if (abort.signal.aborted || this.downloadAbort !== abort || this.state.phase !== 'downloading' || !Number.isFinite(value)) return
            percent = Math.max(percent, Math.min(100, Math.round(value)))
            this.set({ phase: 'downloading', ...this.details(), percent })
          }, abort.signal)
          abort.signal.throwIfAborted()
          this.downloaded = true
          this.set({ phase: 'ready', ...this.details() })
        } catch (error) {
          if (!abort.signal.aborted) throw error
          this.set({ phase: 'available', ...this.details() })
        } finally { this.downloadAbort = null }
      } else if (operation === 'apply' && this.candidate && this.downloaded) {
        this.set({ phase: 'installing', ...this.details() })
        await this.transport.prepare()
        this.transport.install()
      }
    } catch {
      if (operation === 'apply') {
        this.installationFailed()
      } else {
        this.set({ phase: 'error', retry: operation, version: this.candidate?.version })
      }
    } finally { this.busy = false }
  }
}
