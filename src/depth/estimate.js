// Inverse distance in the weather simulation's units. Glass = 1.
// R = distance proxy, G = reliability, B = smooth displacement guide.
const unit = (x) => Math.max(0, Math.min(1, x))
const ramp = (x, a, b) => {
  const t = unit((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}

// Constant time per window via a summed area table. Clip at photo borders.
function average(src, w, h, r) {
  const stride = w + 1,
    sums = new Float64Array(stride * (h + 1))
  const dst = new Float32Array(w * h)
  for (let y = 0; y < h; y++) {
    let row = 0
    for (let x = 0; x < w; x++) {
      row += src[y * w + x]
      sums[(y + 1) * stride + x + 1] = sums[y * stride + x + 1] + row
    }
  }
  for (let y = 0; y < h; y++) {
    const t = Math.max(0, y - r),
      b = Math.min(h, y + 1 + r)
    for (let x = 0; x < w; x++) {
      const l = Math.max(0, x - r),
        a = Math.min(w, x + 1 + r)
      dst[y * w + x] =
        (sums[b * stride + a] - sums[b * stride + l] - sums[t * stride + a] + sums[t * stride + l]) /
        ((a - l) * (b - t))
    }
  }
  return dst
}
export function estimate({ pixels, width: w, height: h }) {
  const n = w * h,
    field = () => new Float32Array(n)
  const lum = field(),
    color = field(),
    low = field(),
    edges = field()
  let sum = 0,
    total2 = 0,
    opaque = 0
  for (let i = 0; i < n; i++) {
    const j = i * 4,
      r = pixels[j] / 255,
      g = pixels[j + 1] / 255,
      b = pixels[j + 2] / 255
    const y = (lum[i] = r * 0.213 + g * 0.715 + b * 0.072)
    low[i] = Math.min(r, g, b)
    color[i] = Math.max(r, g, b) - low[i] + (r - b) * 0.18
    sum += y
    total2 += y * y
    opaque += pixels[j + 3] / 255
  }
  const mean = sum / n,
    sigma = Math.sqrt(Math.max(0, total2 / n - mean * mean))
  const scale = Math.max(0.065, sigma)
  const r = Math.max(3, Math.round(Math.min(w, h) * 0.028))
  const fine = average(lum, w, h, 1),
    mid = average(lum, w, h, r),
    broad = average(lum, w, h, 3 * r)
  const dark = average(low, w, h, 2),
    chroma = average(color, w, h, 2)
  let structure = 0,
    coherence = 0
  for (let i = 0; i < n; i++) {
    const dx = i % w ? i - 1 : i,
      dy = i >= w ? i - w : i
    const edge = Math.abs(lum[dx] - lum[i]) + Math.abs(lum[dy] - lum[i])
    const detail = 0.6 * Math.abs(lum[i] - fine[i]) + 0.4 * Math.abs(fine[i] - mid[i])
    edges[i] = unit((0.33 * edge + detail) / (0.035 + 0.46 * scale))
    structure += ramp(edge + detail, 0.015 + 0.12 * scale, 0.055 + 0.45 * scale)
    coherence += (mid[i] - mean) ** 2
  }
  // Uniform skies, gradual gradients and spatially uncorrelated grain give
  // little usable evidence. Height alone must never produce a visible mask.
  const confidence =
    ramp(sigma, 0.021, 0.11) *
    ramp(coherence / n / (scale * scale), 0.035, 0.31) *
    ramp(structure / n, 0.0008, 0.013) *
    ramp(opaque / n, 0.35, 0.9)
  const texture = average(edges, w, h, r),
    area = average(edges, w, h, 3 * r)
  let d = field()
  const trust = field()
  for (let i = 0; i < n; i++) {
    const y = (Math.floor(i / w) + 0.5) / h
    const contrast = ramp((mean - lum[i]) / scale, -0.85, 1.15)
    const shadow = ramp((mean - dark[i]) / scale, -0.7, 1.45)
    const relief = unit(Math.abs(mid[i] - broad[i]) / scale)
    const detail = unit(texture[i] * 1.6 + area[i] * 0.8 + edges[i] * 0.15)
    const saturation = unit((chroma[i] - 0.045) * 2.7)
    const air = unit(0.5 * contrast + 0.3 * shadow + 0.2 * saturation)
    const near = unit(0.52 * air + 0.25 * detail + 0.17 * y + 0.06 * relief)
    d[i] = 0.075 + 0.79 * ramp(near, 0.06, 0.92)
    const agreement = 1 - Math.abs(air - detail)
    trust[i] =
      confidence *
      unit(0.52 + 0.24 * agreement + 0.29 * detail + 0.18 * Math.abs(contrast - 0.5) * 2 + 0.12 * relief)
  }
  // Range-weighted smoothing avoids bleeding across silhouettes.
  for (const step of [1, 2, 4]) {
    const out = field()
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = y * w + x
        let total = d[i] * 2,
          mass = 2
        for (let dy = -step; dy <= step; dy += step)
          for (let dx = -step; dx <= step; dx += step) {
            if (!(dx || dy) || x + dx < 0 || x + dx >= w || y + dy < 0 || y + dy >= h) continue
            const k = i + dx + dy * w
            const delta = (lum[i] - lum[k]) / (0.028 + scale * 0.44)
            const weight = 1 / (1 + delta * delta * 2 + 22 * (color[i] - color[k]) ** 2)
            total += d[k] * weight
            mass += weight
          }
        out[i] = total / mass
      }
    d = out
  }
  const guide = average(d, w, h, Math.max(2, Math.round(r * 0.6)))
  const data = new Uint8Array(4 * n)
  for (let i = 0; i < n; i++) {
    data[4 * i] = Math.round(d[i] * 255)
    data[4 * i + 1] = Math.round(trust[i] * 255)
    data[4 * i + 2] = Math.round((0.36 + (guide[i] - 0.36) * trust[i]) * 255)
    data[4 * i + 3] = 255
  }
  return { width: w, height: h, data, confidence }
}
