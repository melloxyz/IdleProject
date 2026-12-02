import { isSafeId } from './security'

const PREFIX = 'persist:idleproject-account-'

export function partitionForAccount(accountId: string): string {
  if (!isSafeId(accountId)) {
    throw new Error('invalid account id for a session partition')
  }
  return `${PREFIX}${accountId}`
}

export function isAccountPartition(partition: string): boolean {
  return partition.startsWith(PREFIX) && isSafeId(partition.slice(PREFIX.length))
}
