import { clamp } from './wind.js'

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
