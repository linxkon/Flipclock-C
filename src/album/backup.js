import { legacyWeatherDefaults, restoreWeather, weatherDefaults } from '../scenes/weatherSettings.js'

// The header is UTF-8, followed by original media bytes in album order.
// Keeping the originals as Blob slices avoids a second base64 copy of the album.
const signature = 'FlipClock/1\n'
const limit = 8 * 1024 * 1024
const validMedia = /^(image\/(jpeg|png|webp|avif|heic|heif)|video\/(mp4|webm))$/i
function check(value) {
  if (!value) throw Error('Invalid FlipClock backup')
}
const table = Uint32Array.from({ length: 256 }, (_, v) => {
  for (let b = 0; b < 8; b++) v = (v >>> 1) ^ (v & 1 ? 0xedb88320 : 0)
  return v
})
async function checksum(blob, parts) {
  let crc = -1
  for (let start = 0; start < blob.size; start += 1048576) {
    const chunk = await blob.slice(start, start + 1048576).arrayBuffer()
    if (parts) parts.push(new Blob([chunk]))
    for (const byte of new Uint8Array(chunk)) crc = table[(crc ^ byte) & 255] ^ (crc >>> 8)
  }
  return ~crc >>> 0
}
export async function pack({ settings, quality, items, prefs, scenes }) {
  const photos = items.map(({ id, blob }) => ({
    type: blob.type,
    size: blob.size,
    point: prefs.points[id] || [50, 50],
    scene: scenes[id] || {},
  }))
  const meta = {
    settings: { ...settings },
    quality,
    play: prefs.play,
    period: prefs.period,
    unit: prefs.unit,
    current: Math.max(
      0,
      items.findIndex((item) => item.id === prefs.current),
    ),
    photos,
  }
  for (const [i, item] of items.entries()) photos[i].crc = await checksum(item.blob)
  const header = new Blob([JSON.stringify(meta)])
  check(header.size <= limit)
  return new Blob(
    [
      signature,
      String(header.size).padStart(8, '0'),
      String(await checksum(header)).padStart(10, '0'),
      header,
      ...items.map((item) => item.blob),
    ],
    { type: 'application/octet-stream' },
  )
}
const ranges = {
  scale: [30, 100],
  photoScale: [0, 100],
  tint: [18, 90],
  light: [12, 100],
  shade: [0, 85],
  blur: [0, 26],
  tempo: [0, 2],
  placeX: [0, 1],
  placeY: [0, 1],
  strength: [0, 100],
  particleSize: [50, 200],
  dew: [0, 100],
  frostCover: [0, 100],
}
function pick(data, defaults) {
  const result = {}
  for (const [key, fallback] of Object.entries(defaults)) {
    const v = data[key] ?? fallback
    check(typeof v === typeof fallback)
    if (typeof v === 'number') {
      const [min, max] = ranges[key]
      check(Number.isFinite(v) && v >= min && v <= max)
    }
    result[key] = v
  }
  return result
}
export async function unpack(file, defaults) {
  const offset = signature.length + 18
  const prefix = await file.slice(0, offset).text()
  check(prefix.startsWith(signature) && /^\d{18}$/.test(prefix.slice(signature.length)))
  const length = Number(prefix.slice(signature.length, -10))
  let pos = offset + length
  check(length > 0 && length <= limit && pos <= file.size)
  const header = file.slice(offset, pos)
  check((await checksum(header)) === Number(prefix.slice(-10)))
  const { photos, settings, quality, play, period, unit, current } = JSON.parse(await header.text())
  check(
    Array.isArray(photos) &&
      Number.isInteger(current) &&
      current >= 0 &&
      current < Math.max(1, photos.length),
  )
  check([0, 1, 2].includes(quality) && typeof play === 'boolean' && [1, 60, 3600].includes(unit))
  check(Number.isInteger(period) && period >= 1 && period <= 86400 / unit)
  const prefs = { play, period, unit, current: '', points: {} }
  const items = [],
    scenes = {}
  const batch = Date.now().toString(36) + '-' + Math.random().toString(36).slice(2)
  for (const [i, { type, size, point, scene, crc }] of photos.entries()) {
    check(
      typeof type === 'string' &&
        validMedia.test(type) &&
        Number.isSafeInteger(size) &&
        size > 0 &&
        pos + size <= file.size,
    )
    check(
      Array.isArray(point) &&
        point.length === 2 &&
        point.every((x) => Number.isFinite(x) && x >= 0 && x <= 100),
    )
    const id = batch + '-' + i
    const s = pick(scene, {
      ...(scene.calibrated ? weatherDefaults : legacyWeatherDefaults),
      ...(scene.strength != null && { strength: 50 }),
    })
    check(['auto', 'still', 'air', 'rain', 'snow', 'leaf', 'fire', 'fog', 'frost'].includes(s.preset))
    scenes[id] = restoreWeather(s)
    prefs.points[id] = point
    if (i === current) prefs.current = id
    const blob = file.slice(pos, pos + size, type)
    // WebKit can lose a File slice's offset when IndexedDB persists it.
    // Reuse the verified chunks there, keeping zero-copy slices elsewhere.
    const parts = globalThis.navigator?.vendor?.startsWith('Apple') ? [] : null
    check((await checksum(blob, parts)) === crc)
    items.push({ id, blob: parts ? new Blob(parts, { type }) : blob })
    pos += size
  }
  check(pos === file.size)
  const cfg = pick(settings, defaults)
  check(!cfg.photoScale || cfg.photoScale >= 30)
  return { settings: cfg, quality, prefs, scenes, items }
}
