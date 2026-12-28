import { clamp } from './wind.js'

import { linear, encode, displayRGB } from './tone.js'
export { linear, encode, displayRGB }
const decode = Float32Array.from({ length: 256 }, (_, i) => linear(i / 255))
const luma = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b
const probes = new WeakMap()
const fallback = {
  sky: [0.5, 0.53, 0.57],
  ground: [0.14, 0.13, 0.11],
  sun: [1, 0.93, 0.83],
  direction: [0.5, 0.15],
  key: 0,
  enhanced: false,
  confidence: 0,
  black: 0,
  median: 0,
  white: 0,
  peak: 0,
  exposure: 0.85,
  knee: 0.7,
  w: 1,
  h: 1,
  field: new Uint8Array([108, 131, 155, 160]),
}

function quantiles(hist, count) {
  let acc = 0,
    index = 0
  return [0.05, 0.5, 0.95, 0.985].map((q) => {
    while (index < 256 && acc < count * q) acc += hist[index++]
    return decode[Math.max(0, index - 1)]
  })
}

// Separable sliding boxes. Two passes approximate a tent filter; this keeps
// illumination stable across thin branches without blurring the photograph.
function smooth(src, dst, w, h, r, horizontal) {
  const length = horizontal ? w : h,
    step = horizontal ? 3 : 3 * w
  for (let j = 0; j < (horizontal ? h : w); j++) {
    const base = j * (horizontal ? 3 * w : 3)
    for (let k = 0; k < 3; k++) {
      let sum = 0
      for (let x = -r; x <= r; x++) sum += src[base + k + step * clamp(x, 0, length - 1)]
      for (let x = 0; x < length; x++) {
        dst[base + k + x * step] = sum / (2 * r + 1)
        sum +=
          src[base + k + step * Math.min(length - 1, x + r + 1)] -
          src[base + k + step * Math.max(0, x - r)]
      }
    }
  }
}

export function lightProbe(stats) {
  if (!stats?.data) return fallback
  if (probes.has(stats)) return probes.get(stats)
  const { data, w, h } = stats,
    n = w * h
  const rgb = new Float32Array(3 * n),
    tmp = new Float32Array(3 * n)
  const field = new Uint8Array(4 * n),
    hist = new Uint32Array(256)
  let sum = 0
  for (let i = 0; i < n; i++) {
    const r = (rgb[3 * i] = decode[data[4 * i]]),
      g = (rgb[3 * i + 1] = decode[data[4 * i + 1]]),
      b = (rgb[3 * i + 2] = decode[data[4 * i + 2]])
    const y = luma(r, g, b)
    hist[clamp(Math.round(encode(y) * 255), 0, 255)]++
    sum += y
  }
  const [black, median, white, peak] = quantiles(hist, n)
  const mean = sum / n,
    range = white - black
  const enhanced = stats.confidence != null
  const focus = enhanced ? stats.confidence * (stats.dominance ?? 1) : 0
  // Material energy follows adaptation, with headroom for the top 1.5%.
  const exposure = enhanced
    ? clamp(0.42 + 0.85 * encode(median) + 0.16 * white - 0.19 * peak, 0.39, 1.04)
    : clamp(0.33 + 1.08 * encode(0.58 * median + 0.42 * mean) + 0.075 * white, 0.36, 1.15)
  const knee = enhanced ? 0.69 - 0.16 * peak - 0.06 * range : 0.77 - 0.16 * clamp(range * 1.36)
  const sky = [0, 0, 0],
    ground = [0, 0, 0],
    sun = [0, 0, 0]
  let a = 0,
    b = 0,
    s = 0,
    u = 0,
    v = 0
  const threshold = mean + 0.055 + 0.1 * range
  for (let i = 0; i < n; i++) {
    const x = ((i % w) + 0.5) / w,
      y = (Math.floor(i / w) + 0.5) / h
    const l = luma(rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2])
    const fill = (1 - y) ** 3 * (0.42 + Math.sqrt(l)),
      bounce = y ** 3
    let bright = clamp((l - threshold) / Math.max(0.12, peak - threshold)) ** 3 * clamp((0.72 - y) * 4)
    if (focus && stats.point) {
      const distance = (x - stats.point.x) ** 2 + (y - stats.point.y) ** 2
      bright *= 1 - focus + focus / (1 + distance * 160)
    }
    a += fill
    b += bounce
    s += bright
    u += bright * x
    v += bright * y
    for (let k = 0; k < 3; k++) {
      const c = rgb[3 * i + k]
      sky[k] += c * fill
      ground[k] += c * bounce
      sun[k] += c * bright
    }
  }
  const direction = s > 1 ? [u / s, v / s] : [0.5, 0.15]
  if (enhanced && stats.point) {
    const weight = focus + (1 - focus) * (stats.sun?.confidence ?? 0)
    for (const [k, axis] of ['x', 'y'].entries()) {
      direction[k] += (stats.point[axis] - direction[k]) * weight
    }
  } else if (stats.sun) {
    direction[0] = stats.sun.x
    direction[1] = stats.sun.y
  } else if (stats.point && s > 1) {
    direction[0] += (stats.point.x - direction[0]) * 0.4
    direction[1] += (stats.point.y - direction[1]) * 0.4
  }
  const energy =
    clamp((peak - mean - 0.04) * 2.55) * clamp((peak - 0.12) * 2.65) * clamp(Math.sqrt((27 * s) / n))
  const norm = (values, total) => values.map((c) => c / Math.max(0.0001, total))
  const rx = Math.max(1, Math.round(w * 0.036)),
    ry = Math.max(1, Math.round(h * 0.036))
  for (let i = 0; i < 2; i++) {
    smooth(rgb, tmp, w, h, rx, true)
    smooth(tmp, rgb, w, h, ry, false)
  }
  // Combine neighbourhood brightness with the route towards the inferred
  // source. This is an image-space visibility heuristic, not scene geometry.
  for (let i = 0; i < n; i++) {
    const x = i % w,
      y = Math.floor(i / w)
    const route = (t) => {
      const j =
        3 *
        (clamp(Math.round(x + (direction[0] * w - 0.5 - x) * t), 0, w - 1) +
          w * clamp(Math.round(y + (direction[1] * h - 0.5 - y) * t), 0, h - 1))
      return luma(rgb[j], rgb[j + 1], rgb[j + 2])
    }
    const access = (route(0) * 0.58 + route(0.13) * 0.27 + route(0.31) * 0.15 - median) / (0.12 + range)
    for (let k = 0; k < 3; k++) field[i * 4 + k] = Math.round(clamp(encode(rgb[i * 3 + k])) * 255)
    field[i * 4 + 3] = Math.round(255 * clamp(0.61 + 1.23 * access, 0.18, 1))
  }
  const probe = {
    w,
    h,
    field,
    sky: norm(sky, a),
    ground: norm(ground, b),
    sun: s > 1 ? norm(sun, s) : fallback.sun,
    direction,
    enhanced,
    confidence: stats.confidence ?? stats.sun?.confidence ?? 0,
    peak,
    key: enhanced
      ? Math.max(energy * (0.06 + 0.94 * stats.confidence), stats.confidence * 0.72)
      : energy,
    exposure,
    knee,
    black,
    median,
    white,
  }
  probes.set(stats, probe)
  return probe
}

export function localLight(probe, u, v, out = [0, 0, 0, 0]) {
  const { field, w, h } = probe
  const x = clamp(u * w - 0.5, 0, w - 1),
    y = clamp(v * h - 0.5, 0, h - 1)
  const col = Math.floor(x),
    row = Math.floor(y),
    dx = x - col,
    dy = y - row
  const i = 4 * (row * w + col),
    right = col < w - 1 ? 4 : 0,
    down = row < h - 1 ? 4 * w : 0
  for (let k = 0; k < 4; k++) {
    const j = i + k
    const a = field[j],
      b = field[j + right],
      c = field[j + down],
      d = field[j + right + down]
    out[k] =
      k === 3
        ? (((1 - dx) * a + dx * b) * (1 - dy) + ((1 - dx) * c + dx * d) * dy) / 255
        : ((1 - dx) * decode[a] + dx * decode[b]) * (1 - dy) +
          ((1 - dx) * decode[c] + dx * decode[d]) * dy
  }
  return out
}

export function surfaceRGB(probe, local, albedo, shade, up = 0.8, solar = 1) {
  const y = luma(local[0], local[1], local[2])
  const strength = (0.52 + 0.66 * Math.sqrt(y)) * probe.exposure * (1 - shade * 0.69) ** 2
  const colour = albedo.map((c, k) => {
    const hemi = probe.ground[k] * (1 - up) + probe.sky[k] * up
    const tint = 0.72 + 0.28 * clamp((0.16 + hemi * 0.6 + local[k] * 0.4) / (0.16 + y), 0.37, 1.92)
    return (
      c * strength * (tint + 0.44 * local[3] * probe.sun[k] * probe.key * (probe.enhanced ? solar : 1))
    )
  })
  return displayRGB(colour, probe.knee, probe.enhanced)
}
