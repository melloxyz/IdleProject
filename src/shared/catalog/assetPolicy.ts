export function isCatalogAssetPath(path: unknown): path is string {
  if (typeof path !== 'string' || path.length > 160) return false
  const match = /^catalog\/assets\/([a-z0-9]+(?:[-_][a-z0-9]+)*)\.(?:png|jpe?g|webp)$/.exec(path)
  return !!match && !/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/.test(match[1])
}
