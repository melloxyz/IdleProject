import { isExtensionOrigin } from '../../shared/extensions/manifest'
import type { LiveAccount } from './capabilityBroker'

// Own the generation in main, not in a renderer or a package. Never reuse a
// generation across account replacement, navigation, stop or workspace import.
export class AccountGenerations {
  private sequence = 0
  private readonly current = new Map<string, LiveAccount>()
  constructor(private readonly revoke: (accountId: string) => void) {}
  activate(accountId: string, origin: string): LiveAccount {
    this.invalidate(accountId)
    if (!isExtensionOrigin(origin) || !Number.isSafeInteger(this.sequence + 1)) throw new Error('invalid-live-account')
    const value = Object.freeze({ origin, generation: ++this.sequence })
    this.current.set(accountId, value)
    return value
  }
  resolve(accountId: string): LiveAccount | null { return this.current.get(accountId) ?? null }
  invalidate(accountId: string): void {
    this.current.delete(accountId)
    this.revoke(accountId)
  }
  invalidateAll(): void {
    for (const id of this.current.keys()) this.invalidate(id)
  }
}
