import { win32 } from 'node:path'

/** The launcher supplies the directory of the original portable executable, not its temporary extraction. */
export function portableDataPath(platform: NodeJS.Platform, directory: string | undefined): string | null {
  if (platform !== 'win32' || directory === undefined) return null
  if (!directory.trim() || !win32.isAbsolute(directory)) throw new Error('Invalid portable executable directory')
  return win32.join(directory, 'IdleProject-data')
}

export function canLaunchAtStartup(portable: boolean): boolean {
  return !portable
}
