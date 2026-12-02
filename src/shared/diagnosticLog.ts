import { appendFile, mkdir, rename, rm, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { diagnosticEntry, type DiagnosticEvent } from './resilience'

/** Local bounded JSONL. Never accepts free-form context, URLs, account identifiers or error stacks. */
export class DiagnosticLog {
  private tail: Promise<void> = Promise.resolve()
  private pending = 0
  constructor(private readonly root: string, private readonly limit = 1024 * 1024) {}

  write(event: DiagnosticEvent, code?: unknown): Promise<void> {
    const entry = diagnosticEntry(event, code)
    if (!entry || this.pending >= 128) return Promise.resolve()
    const line = JSON.stringify(entry) + '\n'
    const size = Buffer.byteLength(line)
    if (size > this.limit) return Promise.resolve()
    this.pending++
    const task = this.tail.then(async () => {
      await mkdir(this.root, { recursive: true })
      const current = join(this.root, 'events.jsonl')
      const previous = join(this.root, 'events.previous.jsonl')
      let length = 0
      try { length = (await stat(current)).size }
      catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error }
      if (length + size > this.limit) {
        await rm(previous, { force: true })
        await rename(current, previous)
      }
      await appendFile(current, line, { mode: 0o600 })
    }).finally(() => { this.pending-- })
    this.tail = task.catch(() => undefined)
    return task
  }

  flush(): Promise<void> { return this.tail }
}
