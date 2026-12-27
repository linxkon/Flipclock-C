import { clamp } from '../environment/wind.js'

// Input UV is in the visible, blur-compensated crop, before zoom/pointer motion.
export function projectDepth(map, stats, paper) {
  if (!map || !stats?.sourceRect) return null
  const [x, y, w, h] = stats.sourceRect,
    iw = paper.naturalWidth,
    ih = paper.naturalHeight
  return { map, rect: [x / iw, y / ih, w / iw, h / ih] }
}
export function sampleSurface(view, u, v, out, shift) {
  const {
    rect,
    map: { width: w, height: h, data },
  } = view
  const x = clamp((rect[0] + u * rect[2]) * w - 0.5, 0, w - 1)
  const y = clamp((rect[1] + v * rect[3]) * h - 0.5, 0, h - 1)
  const a = Math.floor(x),
    b = Math.floor(y),
    i = (a + b * w) * 4
  const dx = a + 1 < w ? 4 : 0,
    dy = b + 1 < h ? w * 4 : 0,
    fx = x - a,
    fy = y - b
  const read = (k) =>
    ((data[k] * (1 - fx) + data[k + dx] * fx) * (1 - fy) +
      (data[k + dy] * (1 - fx) + data[k + dy + dx] * fx) * fy) /
    255
  if (shift && (shift.x || shift.y)) {
    const offset = read(i + 2) - 0.36
    return sampleSurface(view, u + (shift.x * offset) / rect[2], v + (shift.y * offset) / rect[3], out)
  }
  out[0] = read(i)
  out[1] = read(i + 1)
  return out
}
const sample = [0, 0]
export function sampleDepth(view, u, v, depth, shift) {
  if (!view || depth >= 0.94) return 1
  sampleSurface(view, u, v, sample, shift)
  const t = clamp((sample[0] - depth + 0.075) / 0.15)
  return 1 - 0.98 * sample[1] * t * t * (3 - 2 * t)
}
