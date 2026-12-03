// Shared release policy. No build metadata in distribution filenames or tags.
export function parseVersion(value) {
  const match = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/.exec(value ?? '')
  if (!match || match[0] !== value || match[4]?.split('.').some(id => /^0\d+$/.test(id))) throw new Error('Invalid release version: ' + value)
  return { core: match.slice(1, 4).map(BigInt), pre: match[4]?.split('.') ?? [] }
}
export function releaseChannel(value) {
  const { core, pre } = parseVersion(value)
  return core[0] === 0n || pre.length ? 'prerelease' : 'stable'
}
export function compareVersions(a, b) {
  const x = parseVersion(a), y = parseVersion(b)
  const cmp = (l, r) => l < r ? -1 : l > r ? 1 : 0
  for (let i = 0; i < 3; i++) {
    const c = cmp(x.core[i], y.core[i])
    if (c) return c
  }
  if (!x.pre.length || !y.pre.length) return cmp(Number(!x.pre.length), Number(!y.pre.length))
  for (let i = 0; i < Math.min(x.pre.length, y.pre.length); i++) {
    const l = x.pre[i], r = y.pre[i]
    const ln = /^\d+$/.test(l), rn = /^\d+$/.test(r)
    const c = ln && rn ? cmp(BigInt(l), BigInt(r)) : ln !== rn ? (ln ? -1 : 1) : cmp(l, r)
    if (c) return c
  }
  return cmp(x.pre.length, y.pre.length)
}
