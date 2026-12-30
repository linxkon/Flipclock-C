import { diagnostic } from '../diagnostics.js'
import DepthWorker from './worker.js?worker&inline'
import { estimate } from './estimate.js'
import { remember } from '../album/storage.js'
import { workerQueue } from '../workerQueue.js'

const cache = new WeakMap()
// Bound session maps even when persistent storage is unavailable.
const recent = new Set()
function touch(item) {
  if (!cache.has(item)) return
  recent.delete(item)
  recent.add(item)
  if (recent.size > 12) {
    const oldest = recent.values().next().value
    recent.delete(oldest)
    cache.delete(oldest)
  }
}
const key = (item) => [location.pathname, 'depth-1', item.id]
const compute = workerQueue(DepthWorker, 5000)
async function load(item, img) {
  const scale = Math.min(1, 384 / Math.max(img.naturalWidth, img.naturalHeight))
  const width = Math.max(1, Math.round(img.naturalWidth * scale)),
    height = Math.max(1, Math.round(img.naturalHeight * scale))
  const stored = item.nas ? null : await remember(key(item), 'get').catch(() => null)
  if (!cache.has(item)) return null
  if (
    stored?.size === item.size &&
    stored.width === width &&
    stored.height === height &&
    stored.data instanceof Uint8Array &&
    stored.data.length === 4 * width * height &&
    Number.isFinite(stored.confidence)
  ) {
    return stored
  }
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(img, 0, 0, width, height)
  const input = { width, height, pixels: ctx.getImageData(0, 0, width, height).data }
  const result = await compute(input).catch(() => {
    diagnostic('depth-fallback')
    return estimate(input)
  })
  result.size = item.size
  if (!item.nas && cache.has(item)) remember(key(item), 'put', result).catch(() => {})
  return result
}
export function depthFor(item, img) {
  if (!cache.has(item))
    cache.set(
      item,
      load(item, img).catch(() => null),
    )
  touch(item)
  return cache.get(item)
}
export function dropDepth(item) {
  recent.delete(item)
  cache.delete(item)
  remember(key(item), 'delete').catch(() => {})
}
