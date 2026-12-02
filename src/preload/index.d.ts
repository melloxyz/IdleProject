import type { IdleProjectAPI } from '@shared/ipc'

declare global {
  interface Window {
    idleproject: IdleProjectAPI
  }
}

export {}
