import { lstat } from 'node:fs/promises'
import { join } from 'node:path'
import { atomicWrite, readBounded } from '@shared/workspaceStore'
import { compareUpdateVersions, safeNotes } from '@shared/updatePolicy'
import type { WhatsNew } from '@shared/updateStatus'
// @ts-expect-error The release workflow's standalone, strict notes generator.
import { releaseNotes } from '../../scripts/release-metadata.mjs'

export function releaseNotesForVersion(changelog: string, version: string): string | null {
  try { return safeNotes(releaseNotes(changelog, version).plain) || null }
  catch { return null }
}

/** Read only the running package's bounded, canonical release notes. */
export async function installedWhatsNew(profile: string, appPath: string, version: string, existingWorkspace: boolean): Promise<WhatsNewStore> {
  const store = new WhatsNewStore(profile)
  const changelog = await readBounded(join(appPath, 'CHANGELOG.md'), 512 * 1024).catch(() => null)
  await store.initialize(version, existingWorkspace, changelog ? releaseNotesForVersion(changelog.toString('utf8'), version) : null)
  return store
}

/** A non-secret acknowledgement marker, independent of account/workspace data. */
export class WhatsNewStore {
  private readonly path: string
  private notice: WhatsNew | null = null
  private writing: Promise<boolean> | null = null
  constructor(profile: string) { this.path = join(profile, 'release-seen.json') }
  get pending(): WhatsNew | null { return this.notice }

  async initialize(version: string, existingWorkspace: boolean, notes: string | null): Promise<void> {
    this.notice = null
    try {
      compareUpdateVersions(version, version)
      let seen: string | null = null
      try {
        if (!(await lstat(this.path)).isFile()) return
        const value: unknown = JSON.parse((await readBounded(this.path, 1024)).toString('utf8'))
        if (!value || typeof value !== 'object' || !('version' in value) || typeof value.version !== 'string') return
        compareUpdateVersions(value.version, value.version)
        seen = value.version
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') return
      }
      if (seen === null && !existingWorkspace) {
        await this.record(version)
        return
      }
      if (seen !== null && compareUpdateVersions(version, seen) <= 0) return
      const text = safeNotes(notes)
      if (text) this.notice = { version, notes: text }
    } catch { /* Missing/invalid notes or inaccessible marker must never prevent startup. */ }
  }

  acknowledge(): Promise<boolean> {
    if (this.writing) return this.writing
    const notice = this.notice
    if (!notice) return Promise.resolve(false)
    this.writing = this.record(notice.version).then(() => {
      this.notice = null
      return true
    }, () => false).finally(() => { this.writing = null })
    return this.writing
  }

  private async record(version: string): Promise<void> {
    await atomicWrite(this.path, JSON.stringify({ version }))
  }
}
