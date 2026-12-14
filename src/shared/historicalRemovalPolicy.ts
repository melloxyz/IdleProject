export type RemovalMarker = { nonce: string; version: string; origin: string; accountId: string }

export function validateRemovalMarker(
  value: unknown, version: string, nonce: string | undefined, port: string, journal: unknown
): value is RemovalMarker {
  if (!value || typeof value !== 'object' || Object.keys(value).sort().join() !== 'accountId,nonce,origin,version') return false
  const marker = value as Record<string, unknown>
  if (!nonce || nonce.length !== 32 || !/^[a-f0-9]+$/.test(nonce) || marker.nonce !== nonce || marker.version !== version ||
      !/^[1-9]\d{0,4}$/.test(port) || Number(port) < 1024 || Number(port) > 65535 ||
      marker.origin !== 'http://127.0.0.1:' + port + '/' || typeof marker.accountId !== 'string' ||
      !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(marker.accountId)) return false
  if (!journal || typeof journal !== 'object' || !('format' in journal) || journal.format !== 1 ||
      !('entries' in journal) || !Array.isArray(journal.entries) || journal.entries.length !== 1) return false
  const [entry] = journal.entries
  return Array.isArray(entry) && entry.length === 2 && entry[0] === marker.accountId && entry[1] === 'cleared'
}
