import { createVideo, loadVideo, unloadVideo } from './video.js'
import { depthFor } from '../depth/cache.js'
import { readPhoto } from './storage.js'

// Always allow the current and next frame. Extra slots share a pixel budget
// (roughly 4 bytes/pixel before compositor surfaces and browser caches).
function playbackWindow(album, index, memory, mobile) {
  const low = memory <= 2
  const count = low ? 2 : mobile || memory <= 4 ? 3 : memory >= 8 ? 5 : 4
  const budget = [0, 0, 8000000, 12000000, 24000000, 32000000][count]
  const result = new Set()
  let pixels = 0
  for (const offset of [0, 1, -1, 2, 3]) {
    const item = album[(index + offset + album.length) % album.length]
    if (!item || result.has(item) || (item.video && offset !== 0 && offset !== 1)) continue
    const cost = item.pixels || 12000000
    if (result.size >= 2 && pixels + cost > budget) continue
    result.add(item)
    pixels += cost
    if (result.size === count) break
  }
  return result
}

export function playback(place, album, prepareScene) {
  const frames = new Map()
  const byImage = new WeakMap()
  let generation = 0,
    timer
  function release(frame) {
    frame.controller?.abort()
    if (frame.item.video && frame.url) unloadVideo(frame.img)
    if (frame.preview) URL.revokeObjectURL(frame.preview)
    frame.preview = null
    if (frame.url) URL.revokeObjectURL(frame.url)
    frame.url = null
  }
  function trim(keep) {
    for (const [item, frame] of frames) {
      if (keep.has(item)) continue
      frames.delete(item)
      if (!frame.img.isConnected) release(frame)
    }
  }
  function detach(img) {
    const frame = img && byImage.get(img)
    if (!frame) return
    if (frame.item.video && frames.get(frame.item) === frame) {
      img.pause()
      img.currentTime = 0
    }
    if (frames.get(frame.item) !== frame) release(frame)
  }
  async function decode(frame) {
    const { item, img } = frame
    if (item.nas) frame.controller = new AbortController()
    const timeout = item.nas ? setTimeout(() => frame.controller.abort(), 45000) : null
    let blob
    try {
      blob = await readPhoto(place, item, 'display', frame.controller?.signal)
    } finally {
      clearTimeout(timeout)
    }
    if (frames.get(item) !== frame) throw Error('Cancelled')
    frame.url = URL.createObjectURL(blob)
    const start = performance.now()
    if (item.video) {
      const [thumb] = await Promise.all([readPhoto(place, item, 'thumb'), loadVideo(img, frame.url)])
      if (frames.get(item) !== frame) throw Error('Cancelled')
      frame.preview = URL.createObjectURL(thumb)
      frame.decodeMs = Math.round(performance.now() - start)
      frame.depth = Promise.resolve(null)
      return frame
    }
    img.src = frame.url
    await img.decode()
    frame.decodeMs = Math.round(performance.now() - start)
    if (!img.naturalWidth || frames.get(item) !== frame) throw Error('Invalid frame')
    item.pixels = img.naturalWidth * img.naturalHeight
    frame.depth = depthFor(item, img).then((map) => (frame.map = map))
    return frame
  }
  function get(item) {
    if (!frames.has(item)) {
      const frame = { item, img: item.video ? createVideo() : new Image(), map: null }
      frames.set(item, frame)
      byImage.set(frame.img, frame)
      frame.ready = decode(frame).catch((error) => {
        if (frames.get(item) === frame) frames.delete(item)
        release(frame)
        throw error
      })
    }
    return frames.get(item).ready
  }
  function stop() {
    ++generation
    clearTimeout(timer)
  }
  function plan(index, autoplay) {
    stop()
    if (!autoplay) {
      trim(new Set([album[index]]))
      return
    }
    const token = generation
    const keep = playbackWindow(
      album,
      index,
      navigator.deviceMemory,
      matchMedia('(pointer: coarse)').matches,
    )
    trim(keep)
    timer = setTimeout(async () => {
      for (const item of keep) {
        if (token !== generation || document.hidden) return
        if (
          item === album[index] ||
          (item === album[(index + album.length - 1) % album.length] && album.length > 2)
        )
          continue
        try {
          const frame = await get(item)
          await frame.depth
          if (!item.video && token === generation && !document.hidden) prepareScene(item, frame.img)
        } catch {
          // Retry on selection. Only foreground failures should skip a slide.
        }
      }
    }, 100)
  }
  return {
    get,
    plan,
    stop,
    detach,
    trim,
    get count() {
      return frames.size
    },
    ready(item) {
      return !!frames.get(item)?.depth
    },
  }
}
