import { IMAGE_LIMIT, hashBytes } from './disk'
import { isCatalogAssetPath } from '@shared/catalog/assetPolicy'

type RasterInfo = { mime: 'image/png' | 'image/jpeg' | 'image/webp'; width: number; height: number }
type Dimensions = Pick<RasterInfo, 'width' | 'height'>

/** Inspect bounded container/frame structure, not a full compressed-pixel decoder. */
function png(b: Buffer): RasterInfo | null {
  if (b.length < 45 || !b.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10])) ||
      b.readUInt32BE(8) !== 13 || b.toString('ascii', 12, 16) !== 'IHDR') return null
  let data = false
  for (let i = 33; i + 12 <= b.length;) {
    const size = b.readUInt32BE(i), type = b.toString('ascii', i + 4, i + 8)
    const end = i + 12 + size
    if (end > b.length || ['IHDR', 'acTL', 'fcTL', 'fdAT'].includes(type)) return null
    if (type === 'IDAT' && size > 0) data = true
    if (type === 'IEND') return size === 0 && end === b.length && data
      ? { mime: 'image/png', width: b.readUInt32BE(16), height: b.readUInt32BE(20) } : null
    i = end
  }
  return null
}
function jpeg(b: Buffer): RasterInfo | null {
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8 || b[b.length - 2] !== 0xff || b[b.length - 1] !== 0xd9) return null
  let i = 2
  let frame: Dimensions | null = null
  while (i + 4 <= b.length && b[i] === 0xff) {
    while (i < b.length && b[i] === 0xff) i++
    const marker = b[i++]
    if (marker === 0xd9 || i + 2 > b.length) return null
    const n = b.readUInt16BE(i)
    if (n < 2 || i + n > b.length) return null
    if (marker === 0xda) return frame && i + n < b.length - 2 ? { mime: 'image/jpeg', ...frame } : null
    if ([0xc0, 0xc1, 0xc2].includes(marker) && n >= 8) {
      if (frame) return null
      frame = { width: b.readUInt16BE(i + 5), height: b.readUInt16BE(i + 3) }
    } else if ([0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf].includes(marker)) return null
    i += n
  }
  return null
}
function webpFrame(b: Buffer, chunk: string, offset: number, size: number): Dimensions | null {
  if (chunk === 'VP8L' && size >= 5 && b[offset] === 0x2f) {
    const bits = b.readUInt32LE(offset + 1)
    if (bits >>> 29) return null
    return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 }
  }
  if (chunk === 'VP8 ' && size >= 10 && !(b[offset] & 1) && b[offset + 3] === 0x9d && b[offset + 4] === 1 && b[offset + 5] === 0x2a)
    return { width: b.readUInt16LE(offset + 6) & 0x3fff, height: b.readUInt16LE(offset + 8) & 0x3fff }
  return null
}
function webp(b: Buffer): RasterInfo | null {
  if (b.length < 25 || b.toString('ascii', 0, 4) !== 'RIFF' || b.readUInt32LE(4) + 8 !== b.length || b.toString('ascii', 8, 12) !== 'WEBP') return null
  let canvas: Dimensions | null = null, frame: Dimensions | null = null
  let i = 12
  for (; i + 8 <= b.length;) {
    const chunk = b.toString('ascii', i, i + 4), n = b.readUInt32LE(i + 4), offset = i + 8
    const end = offset + n + (n & 1)
    if (end > b.length || chunk === 'ANIM' || chunk === 'ANMF') return null
    if (chunk === 'VP8X') {
      if (i !== 12 || n !== 10 || (b[offset] & 2)) return null
      canvas = { width: b.readUIntLE(offset + 4, 3) + 1, height: b.readUIntLE(offset + 7, 3) + 1 }
    } else if (chunk === 'VP8 ' || chunk === 'VP8L') {
      if (frame) return null
      frame = webpFrame(b, chunk, offset, n)
      if (!frame) return null
    }
    i = end
  }
  if (i !== b.length || !frame || (canvas && (canvas.width !== frame.width || canvas.height !== frame.height))) return null
  return { mime: 'image/webp', ...frame }
}
export function rasterInfo(bytes: Buffer): RasterInfo | null {
  if (bytes.length > IMAGE_LIMIT) return null
  return png(bytes) ?? jpeg(bytes) ?? webp(bytes)
}
export function verifyRaster(bytes: Buffer, path: string, hash: string): RasterInfo['mime'] | null {
  if (bytes.length > IMAGE_LIMIT || !isCatalogAssetPath(path) || hashBytes(bytes) !== hash) return null
  const info = rasterInfo(bytes)
  if (!info || info.width < 1 || info.height < 1 || info.width > 2048 || info.height > 2048 || info.width * info.height > 2_000_000) return null
  const expected = path.endsWith('.png') ? 'image/png' : path.endsWith('.webp') ? 'image/webp' : 'image/jpeg'
  return info.mime === expected ? info.mime : null
}
