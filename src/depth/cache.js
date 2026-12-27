import DepthWorker from './worker.js?worker&inline'
import { estimate } from './estimate.js'
import { remember } from '../album/storage.js'

const cache = new WeakMap()
// Only evict entries after the durable copy has been confirmed. If storage
// is blocked, keep the session copy as long as the album item exists.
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
function compute(input) {
  return new Promise((resolve, reject) => {
    const worker = new DepthWorker()
    const timer = setTimeout(() => stop(null), 5000)
    function stop(result) {
      clearTimeout(timer)
      worker.terminate()
      if (result) resolve(result)
      else reject(Error('Depth worker unavailable'))
    }
    worker.onmessage = (e) => stop(e.data)
    worker.onerror = (e) => {
      e.preventDefault()
      stop(null)
    }
    worker.postMessage(input)
  })
}
async function load(item, img) {
  const scale = Math.min(1, 384 / Math.max(img.naturalWidth, img.naturalHeight))
  const width = Math.max(1, Math.round(img.naturalWidth * scale)),
    height = Math.max(1, Math.round(img.naturalHeight * scale))
  const stored = await remember(key(item), 'get').catch(() => null)
  if (
    stored?.size === item.blob.size &&
    stored.width === width &&
    stored.height === height &&
    stored.data instanceof Uint8Array &&
    stored.data.length === 4 * width * height &&
    Number.isFinite(stored.confidence)
  ) {
    touch(item)
    return stored
  }
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(img, 0, 0, width, height)
  const input = { width, height, pixels: ctx.getImageData(0, 0, width, height).data }
  const result = await compute(input).catch(() => estimate(input))
  result.size = item.blob.size
  if (cache.has(item))
    remember(key(item), 'put', result)
      .then(() => touch(item))
      .catch(() => {})
  return result
}
export function depthFor(item, img) {
  if (!cache.has(item))
    cache.set(
      item,
      load(item, img).catch(() => null),
    )
  if (recent.has(item)) touch(item)
  return cache.get(item)
}
export function dropDepth(item) {
  recent.delete(item)
  cache.delete(item)
  remember(key(item), 'delete').catch(() => {})
}
