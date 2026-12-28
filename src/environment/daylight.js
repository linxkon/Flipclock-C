import { clamp } from './wind.js'

function ramp(low, high, value) {
  const t = clamp((value - low) / (high - low))
  return t * t * (3 - 2 * t)
}
// Work on the existing small display-luminance sample. Exposure metering
// separately decodes the three original channels in lightProbe().
export function findSources({ w, h, lum, mean, data }) {
  const n = w * h
  const levels = lum.slice().sort()
  const threshold = Math.max(0.64, levels[Math.floor(n * 0.965)], mean + 0.09)
  const seen = new Uint8Array(n),
    queue = new Int32Array(n)
  const candidates = []
  for (let i = 0; i < n; i++) {
    if (seen[i] || lum[i] < threshold) continue
    let count = 1,
      weight = 0,
      sx = 0,
      sy = 0,
      edges = 0,
      peak = i
    queue[0] = i
    seen[i] = 1
    for (let k = 0; k < count; k++) {
      const j = queue[k],
        x = j % w,
        y = Math.floor(j / w)
      const f = (0.025 + lum[j] - threshold) ** 2
      weight += f
      sx += f * (x + 0.5)
      sy += f * (y + 0.5)
      if (lum[j] > lum[peak]) peak = j
      if (!x || !y || x === w - 1 || y === h - 1) edges++
      for (const next of [j - 1, j + 1, j - w, j + w]) {
        if (next < 0 || next >= n || seen[next] || lum[next] < threshold || Math.abs((next % w) - x) > 1)
          continue
        seen[next] = 1
        queue[count++] = next
      }
    }
    const x = sx / (weight * w),
      y = sy / (weight * h)
    if (count < 2 || count > n * 0.22 || y > 0.72) continue
    // Compare the core with the surrounding sky. A single lamp may inform
    // a local glint, but cannot light an entire landscape.
    let core = 0,
      ring = 0,
      a = 0,
      b = 0
    for (let row = Math.max(0, Math.floor((y - 0.2) * h)); row < Math.min(h, (y + 0.2) * h); row++)
      for (let col = Math.max(0, Math.floor((x - 0.2) * w)); col < Math.min(w, (x + 0.2) * w); col++) {
        const r = ((col + 0.5) / w - x) ** 2 + ((row + 0.5) / h - y) ** 2
        const v = lum[row * w + col]
        if (r < 0.0016) {
          core += v
          a++
        } else if (r > 0.0064 && r < 0.04) {
          ring += v
          b++
        }
      }
    core /= Math.max(1, a)
    const falloff = core - ring / Math.max(1, b)
    const area = clamp(count / (n * 0.005)) * clamp((0.16 - count / n) * 9)
    const score =
      area *
      clamp((core - 0.55) * 3.7) *
      clamp((falloff - 0.018) * 6.8) *
      (1 - 0.8 * clamp(edges / Math.sqrt(count))) *
      clamp((0.68 - y) * 3)
    const color = [0, 1, 2].map((k) => Math.round(145 + data[peak * 4 + k] * 0.43)).join(',')
    candidates.push({ x, y, color, score, count, core, falloff })
  }
  candidates.sort((a, b) => b.score - a.score || b.count - a.count)
  const point = candidates[0] ?? null
  if (!point) return { point, sun: null, confidence: 0 }
  // When openings compete, use the luminance-weighted centre of the whole
  // bright field in lightProbe. Its position survives a swap in patch rank.
  const rival = (candidates[1]?.score ?? 0) / Math.max(0.001, point.score)
  const dominance = 1 - ramp(0.25, 0.75, rival)
  const confidence = point.score * clamp((mean - 0.1) * 6) * (1 - 0.65 * rival)
  // Only a dominant patch can cast rays. Fade them in at the detection
  // thresholds instead of switching on a full-strength shaft.
  const beam =
    confidence *
    dominance *
    ramp(0.4, 0.6, confidence) *
    ramp(0.76, 0.82, point.core) *
    ramp(0.09, 0.15, point.falloff) *
    ramp(0.21, 0.27, mean) *
    (1 - ramp(0.48, 0.55, point.y))
  const sun = beam > 0 ? { ...point, confidence: beam } : null
  return { point, dominance, sun, confidence }
}

// Require a connected bright neighbourhood and local falloff. Reject a
// uniformly white sky, a clipped point and bright objects below the horizon.
export function identifySun(stats) {
  const { w, h, lum, mean, point } = stats
  if (!point || point.y > 0.55) return null
  const cx = Math.floor(point.x * w),
    cy = Math.floor(point.y * h)
  let inner = 0,
    outer = 0,
    n = 0,
    m = 0,
    bright = 0
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const l = lum[x + w * y]
      const r = ((cx - x) / w) ** 2 + ((cy - y) / h) ** 2
      if (l > 0.8) bright++
      if (r < 0.00145) {
        inner += l
        n++
      } else if (r > 0.008 && r < 0.0484) {
        outer += l
        m++
      }
    }
  const peak = inner / Math.max(1, n),
    delta = peak - outer / Math.max(1, m)
  const confidence =
    clamp((peak - 0.66) * 4.6) *
    clamp((delta - 0.033) * 6.5) *
    clamp((peak - mean - 0.09) * 3.8) *
    clamp((0.43 - bright / (w * h)) * 5)
  return confidence > 0.07 ? { ...point, confidence } : null
}

// Pre-integrate transmittance along each ray through the visible luminance
// field. Cache this on the CPU so the full-screen pass only needs a few taps.
export function scatterMap(stats) {
  const { sun, w, h, lum, mean } = stats
  const width = w * 3,
    height = h * 3,
    data = new Uint8Array(width * height * 4)
  const sample = (u, v) => {
    const x = clamp(u * w - 0.5, 0, w - 1.001),
      y = clamp(v * h - 0.5, 0, h - 1.001)
    const a = Math.floor(x),
      b = Math.floor(y),
      i = a + b * w,
      t = x - a,
      f = y - b
    return (
      (lum[i] * (1 - t) + lum[i + 1] * t) * (1 - f) + (lum[i + w] * (1 - t) + lum[i + w + 1] * t) * f
    )
  }
  const cutoff = clamp(mean + 0.12, 0.38, 0.74)
  for (let j = 0; j < height; j++)
    for (let i = 0; i < width; i++) {
      const x = (i + 0.5) / width,
        y = (j + 0.5) / height,
        dx = x - sun.x,
        dy = y - sun.y
      const span = Math.hypot(dx, dy)
      let opticalDepth = 0,
        energy = 0,
        halo = 0
      for (let k = 1; k <= 24; k++) {
        const f = k / 24,
          v = sample(sun.x + dx * f, sun.y + dy * f)
        opticalDepth += clamp((cutoff - v) * 4) * span * 0.53
        energy += Math.exp(-opticalDepth) * f
        const a = k * 2.39996,
          r = 0.075 * f * f
        halo += clamp((sample(x + Math.sin(a) * r, y + Math.cos(a) * r) - 0.67) * 3)
      }
      // Sample the actual gaps around the source, projected along the ray.
      // Dense cloud or tree silhouettes suppress only their angular sector.
      let aperture = 0
      for (const r of [0.046, 0.078, 0.11]) {
        const ratio = Math.min(1, r / Math.max(0.001, span))
        aperture += clamp((sample(sun.x + dx * ratio, sun.y + dy * ratio) - cutoff) * 3.8) / 3
      }
      const idx = (i + width * j) * 4
      data[idx] = Math.round(255 * clamp(energy / 12.5) * (0.29 + 0.71 * aperture))
      data[idx + 1] = Math.round((255 * halo) / 24)
      data[idx + 2] = Math.round(255 * sample(x, y))
      data[idx + 3] = 255
    }
  return { data, width, height }
}
