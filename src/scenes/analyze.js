import { identifySun, findSources } from '../environment/daylight.js'
const metered = new WeakMap()
export function withLighting(stats) {
  if (!stats?.data) return stats
  if (!metered.has(stats)) metered.set(stats, { ...stats, ...findSources(stats) })
  return metered.get(stats)
}

export function analyse(paper, crop, cfg) {
  const w = innerWidth >= innerHeight ? 112 : 68,
    h = innerWidth >= innerHeight ? 68 : 112,
    n = w * h,
    c = document.createElement('canvas')
  c.width = w
  c.height = h
  const ctx = c.getContext('2d', { willReadFrequently: true })
  ctx.imageSmoothingQuality = 'high'
  const bleed = 1 + (cfg.blur * 6) / Math.max(1, Math.min(innerWidth, innerHeight))
  const sw = crop.w / bleed,
    sh = crop.h / bleed
  const sourceRect = [crop.x + (crop.w - sw) / 2, crop.y + (crop.h - sh) / 2, sw, sh]
  ctx.drawImage(paper, ...sourceRect, 0, 0, w, h)
  const data = ctx.getImageData(0, 0, w, h).data,
    lum = new Float32Array(n),
    detail = new Float32Array(n)
  let mean = 0,
    sat = 0,
    warm = 0,
    white = 0,
    cool = 0,
    green = 0,
    top = 0,
    variance = 0
  for (let i = 0; i < n; i++) {
    const r = data[i * 4] / 255,
      g = data[i * 4 + 1] / 255,
      b = data[i * 4 + 2] / 255,
      l = 0.213 * r + 0.715 * g + 0.072 * b,
      chroma = Math.max(r, g, b) - Math.min(r, g, b)
    lum[i] = l
    mean += l
    sat += chroma
    variance += l * l
    if (i < n / 2) top += l
    if (l > 0.73 && chroma < 0.115 && b >= r - 0.035) white++
    if (r > g + 0.065 && g > b + 0.035 && r > 0.33 && i > n * 0.18) warm++
    if (b > r + 0.023 && g > r - 0.025) cool++
    if (g > r + 0.018 && g > b + 0.012) green++
  }
  mean /= n
  top /= n / 2
  sat /= n
  const contrast = Math.sqrt(Math.max(0, variance / n - mean * mean))
  let best = -1,
    point = null
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x,
        v = lum[i]
      detail[i] =
        Math.abs(v - lum[i + (x < w - 1 ? 1 : -1)]) + Math.abs(v - lum[i + (y < h - 1 ? w : -w)])
      if (y > h * 0.64 || x < 2 || y < 2 || x >= w - 2 || v < 0.64) continue
      let sum = 0
      for (let j = -2; j <= 2; j++) for (let k = -2; k <= 2; k++) sum += lum[i + j * w + k]
      const local = sum / 25
      const score = (local * 0.78 + v * 0.22 - mean) * (0.98 - (y / h) * 0.65) - detail[i] * 0.15
      if (score > best && local > 0.55) {
        best = score
        point = {
          x: (x + 0.5) / w,
          y: (y + 0.5) / h,
          color: [0, 1, 2].map((k) => Math.round(145 + data[i * 4 + k] * 0.43)).join(','),
        }
      }
    }
  let preset = 'still',
    reason = '保留原色'
  if (contrast > 0.045) {
    preset = 'air'
    reason = '柔和日光'
    if (mean < 0.3 && green / n > 0.12) {
      preset = 'fire'
      reason = '暗部偏绿'
    } else if (mean < 0.19 && cool / n < 0.24) {
      preset = 'still'
      reason = '低照度'
    } else if (white / n > 0.24 && sat < 0.14 && cool / n > 0.12 && mean > 0.49) {
      preset = 'snow'
      reason = '明亮冷调'
    } else if (sat < 0.145 && cool / n > 0.32 && mean < 0.51 && top < 0.64) {
      preset = 'rain'
      reason = '冷灰色调'
    } else if (warm / n > 0.29 && mean > 0.23 && mean < 0.68 && sat > 0.14) {
      preset = 'leaf'
      reason = '暖橙色调'
    } else if (mean < 0.34) {
      preset = 'still'
      reason = '低照度'
    }
  }
  const stats = {
    sourceRect,
    data,
    fx: crop.fx,
    fy: crop.fy,
    w,
    h,
    lum,
    detail,
    mean,
    preset,
    reason,
    point: best > 0.145 && contrast > 0.06 ? point : null,
  }
  stats.sun = identifySun(stats)
  return stats
}
export function region(stats, x, y, width, height) {
  if (!stats?.lum) return { busy: 0, light: 0.45 }
  const { w, h, lum, detail } = stats
  let sum = 0,
    edge = 0,
    num = 0
  for (let a = Math.max(0, Math.floor(y * h)); a < Math.min(h, (y + height) * h); a++)
    for (let b = Math.max(0, Math.floor(x * w)); b < Math.min(w, (x + width) * w); b++) {
      const i = a * w + b
      sum += lum[i]
      edge += detail[i] + Math.abs(lum[i] - stats.mean) * 0.22
      num++
    }
  return { busy: edge / Math.max(1, num), light: sum / Math.max(1, num) }
}
