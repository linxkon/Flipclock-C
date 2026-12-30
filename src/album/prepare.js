import { videoPreview } from './video.js'
import ImportWorker from './importWorker.js?worker&inline'
import { workerQueue } from '../workerQueue.js'
import { copies } from './copies.js'

const background = workerQueue(ImportWorker, 30000)
export function createEntry(id, blob, thumb, display, pixels) {
  return {
    id,
    blob,
    thumb,
    display,
    pixels,
    size: blob.size,
    thumbStored: !!thumb,
    displayStored: !!display,
  }
}

export async function preparePhoto(blob, id, batch = false) {
  const extension = blob.name?.match(/\.(mp4|webm)$/i)?.[1]
  if (extension && (!blob.type || blob.type === 'application/octet-stream'))
    blob = blob.slice(0, blob.size, 'video/' + extension.toLowerCase())
  if (/^video\/(mp4|webm)$/i.test(blob.type)) {
    try {
      const { thumb, pixels } = await videoPreview(blob)
      return { ...createEntry(id, blob, thumb, null, pixels), video: true }
    } catch {
      return null
    }
  }
  if (!/^image\/(jpeg|png|webp|avif|heic|heif)$/i.test(blob.type)) return null
  const ratio = window.devicePixelRatio || 1
  const w = Math.max(screen.width, innerWidth) * ratio
  const h = Math.max(screen.height, innerHeight) * ratio
  if (batch && window.OffscreenCanvas && window.createImageBitmap) {
    const result = await background({ blob, w, h }).catch(() => null)
    if (result) return createEntry(id, blob, result.thumb, result.display, result.pixels)
  }
  const url = URL.createObjectURL(blob)
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    if (!img.naturalWidth || !img.naturalHeight) return null
    const result = await copies(
      img,
      w,
      h,
      () => document.createElement('canvas'),
      (canvas, type, quality) => new Promise((resolve) => canvas.toBlob(resolve, type, quality)),
    ).catch(() => ({ pixels: img.naturalWidth * img.naturalHeight }))
    return createEntry(id, blob, result.thumb, result.display, result.pixels)
  } catch {
    return null
  } finally {
    URL.revokeObjectURL(url)
  }
}
