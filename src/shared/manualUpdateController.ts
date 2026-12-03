import type { ManualUpdateCandidate } from './updatePolicy'
import { updateActions, type UpdateCommand, type UpdateStatus } from './updateStatus'

/** Read-only updater: opens a validated official release page, never downloads or runs a binary. */
export class ManualUpdateController {
  private state: UpdateStatus = { phase: 'idle' }
  private candidate: ManualUpdateCandidate | null = null
  private busy = false

  constructor(
    private readonly check: () => Promise<ManualUpdateCandidate | null>,
    private readonly open: (url: string) => Promise<void>,
    private readonly publish: (status: UpdateStatus) => void
  ) {}
  get status(): UpdateStatus { return this.state }
  private set(state: UpdateStatus): void { this.state = state; this.publish(state) }

  async command(command: UpdateCommand): Promise<void> {
    if (this.busy || !updateActions(this.state).includes(command)) return
    this.busy = true
    try {
      if (command === 'open-release' && this.candidate) {
        await this.open(this.candidate.url)
      } else if (command === 'check' || command === 'retry') {
        this.candidate = null
        this.set({ phase: 'checking' })
        this.candidate = await this.check()
        const candidate = this.candidate
        this.set(candidate ? { phase: 'manual-available', version: candidate.version, notes: candidate.notes, artifact: candidate.artifact } : { phase: 'current' })
      }
    } catch {
      this.candidate = null
      this.set({ phase: 'error', retry: 'check' })
    } finally { this.busy = false }
  }
}
