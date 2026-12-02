import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { DiagnosticLog } from './diagnosticLog'
let dir: string
beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), 'idle-log-')) })
afterEach(async () => { await rm(dir, { recursive: true, force: true }) })
describe('local diagnostics', () => {
  it('serializes events without leaking arbitrary inputs', async () => {
    const log = new DiagnosticLog(dir, 4096)
    await Promise.all([log.write('startup'), log.write('game-load-failed', 'https://secret'), log.write('shutdown')])
    const lines = (await readFile(join(dir, 'events.jsonl'), 'utf8')).trim().split('\n').map(line => JSON.parse(line))
    expect(lines.map(line => line.event)).toEqual(['startup', 'game-load-failed', 'shutdown'])
    expect(JSON.stringify(lines)).not.toContain('secret')
  })
  it('rotates within a fixed two-file bound', async () => {
    const log = new DiagnosticLog(dir, 180)
    for (let i = 0; i < 20; i++) await log.write('game-load-failed', -105)
    const names = await readdir(dir)
    expect(names.sort()).toEqual(['events.jsonl', 'events.previous.jsonl'])
    for (const name of names) expect((await readFile(join(dir, name))).length).toBeLessThanOrEqual(180)
  })
  it('rejects unknown event names without creating a file', async () => {
    const log = new DiagnosticLog(dir)
    await log.write('https://secret' as never)
    expect(await readdir(dir)).toEqual([])
  })
})
