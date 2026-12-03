type Task = {
  key: string
  load: () => Promise<string | null>
  result: Promise<string | null>
  resolve: (value: string | null) => void
  users: number
  started: boolean
}

/** Bound IPC concurrency and share repeated cards without retaining resolved image data. */
export class ArtworkQueue {
  private readonly tasks = new Map<string, Task>()
  private active = 0
  constructor(private readonly limit = 4, private readonly capacity = 256) {}
  acquire(key: string, load: () => Promise<string | null>) {
    let task = this.tasks.get(key)
    if (!task) {
      if (this.tasks.size >= this.capacity) return { result: Promise.resolve(null), release: () => undefined }
      let resolve!: Task['resolve']
      const result = new Promise<string | null>(done => { resolve = done })
      task = { key, load, result, resolve, users: 0, started: false }
      this.tasks.set(key, task)
    }
    const current = task
    current.users++
    this.pump()
    let released = false
    return {
      result: current.result,
      release: () => {
        if (released) return
        released = true
        current.users--
        if (!current.started && current.users === 0 && this.tasks.get(key) === current) {
          this.tasks.delete(key)
          current.resolve(null)
        }
      }
    }
  }
  private pump(): void {
    for (const task of this.tasks.values()) {
      if (this.active >= this.limit) break
      if (task.started || task.users === 0) continue
      task.started = true
      this.active++
      void Promise.resolve().then(task.load).catch(() => null).then(value => {
        this.active--
        this.tasks.delete(task.key)
        task.resolve(value)
        this.pump()
      })
    }
  }
}
