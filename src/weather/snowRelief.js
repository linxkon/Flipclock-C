import { clamp } from '../environment/wind.js'
import { localLight, surfaceRGB } from '../environment/lighting.js'

// One cross-section per collision sample. The compact base blocks more
// light, while the fresh cap scatters it further down the front face.
export function section(h, loose, noise, i) {
  const depth = h[i],
    fresh = clamp(loose[i] / Math.max(depth, 0.00001))
  const left = h[Math.max(0, i - 1)],
    right = h[Math.min(h.length - 1, i + 1)]
  const slope = (right - left) * 0.5 * (h.length - 1)
  const hollow = clamp(((left + right) * 0.5 - depth) * 115)
  return {
    height: depth * (0.97 + 0.07 * noise[i]),
    lip: depth * (0.115 + 0.135 * noise[(i + 11) % h.length] + 0.05 * fresh),
    cap: 0.24 + 0.23 * fresh + 0.09 * noise[i],
    fresh,
    slope,
    hollow,
  }
}
export function normalLight(slope, dx, dy) {
  return clamp((dy - slope * dx) / Math.sqrt((1 + slope * slope) * (dx * dx + dy * dy + 0.05)))
}
const lerp = (a, b, t) => a + (b - a) * t
export function drawRelief(ctx, snow, res, probe, u, v, span, shade, clouds, card) {
  const { h, loose, noise } = snow
  let high = 0,
    low = 0
  const sections = Array.from(h, (_, i) => {
    const s = section(h, loose, noise, i)
    const x = u + (i / (h.length - 1) - 0.5) * span
    const env = localLight(probe, x, v)
    const lit = normalLight(
      s.slope,
      probe.direction[0] - x,
      Math.max(0.22, v - probe.direction[1] + 0.22),
    )
    const solar = clouds?.solar ?? 1
    const key = probe.key * env[3] * solar
    const shadeHere = clouds?.bytes
      ? clouds.at((card.x + (i / (h.length - 1)) * card.w) / innerWidth, card.y / innerHeight)
      : 0
    const sun = 0.79 + 0.21 * lit + key * (lit - 0.56) * 0.37
    const ao = (1 - 0.24 * s.hollow) * (1 - shadeHere * (probe.enhanced ? 0.4 : 1))
    s.top = surfaceRGB(probe, env, [1.47, 1.54, 1.65], shade, 1, solar).map((c) => c * sun * ao)
    s.face = surfaceRGB(probe, env, [0.77, 0.9, 1.1], shade, 0.65, solar).map(
      (c) => c * (0.8 + 0.17 * s.fresh) * ao * sun,
    )
    s.base = surfaceRGB(probe, env, [0.19, 0.32, 0.51], shade, 0.27, solar).map(
      (c) => c * (0.68 + 0.25 * s.fresh) * ao,
    )
    high = Math.max(high, s.height)
    low = Math.max(low, s.lip)
    return s
  })
  if (!high) return
  // Paint only the occupied band. Shadows are outside the snow but share
  // its footprint so an opening swept through the ridge stays transparent.
  const above = Math.ceil(high * res) + 2
  const rows = above + Math.ceil(low * res + Math.min(0.022, high * 0.54) * res) + 3
  let strip = snow.strip
  if (strip?.width !== res || strip.height < rows)
    strip = snow.strip = ctx.createImageData(res, rows + 6)
  const data = strip.data
  data.fill(0)
  for (let x = 0; x < res; x++) {
    const p = ((x + 0.5) * (h.length - 1)) / res,
      i = Math.floor(p),
      f = p - i
    const a = sections[i],
      b = sections[i + 1]
    const height = lerp(a.height, b.height, f) * res,
      foot = lerp(a.lip, b.lip, f) * res
    if (height < 0.02) continue
    const cap = lerp(a.cap, b.cap, f)
    const shadow = Math.min(0.022 * res, height * 0.54) + 1
    for (let j = Math.floor(above - height); j < above + foot + shadow; j++) {
      const y = j + 0.5 - above,
        t = clamp((y + height) / (height + foot))
      const alpha = clamp(y + height + 0.5) * clamp(foot - y + 0.5)
      const k = 4 * (x + j * res)
      if (alpha > 0) {
        const lower = clamp((t - cap) / (1 - cap))
        const rounded = lower * lower * (2 - lower)
        const crown = clamp(t / cap)
        const face = crown * crown * (3 - 2 * crown)
        // Stationary sub-pixel grain follows the shelf, never the flip.
        const grain = (noise[(x * 17 + (j - above + res) * 31) % h.length] - 0.5) * (9 + 13 * a.fresh)
        for (let c = 0; c < 3; c++) {
          const top = lerp(a.top[c], b.top[c], f)
          const side = lerp(a.face[c], b.face[c], f)
          const base = lerp(a.base[c], b.base[c], f)
          data[k + c] = lerp(lerp(top, side, face * 0.68), base, rounded) + grain
        }
        data[k + 3] = 255 * alpha * clamp(height + foot)
      } else if (y > foot) {
        data[k] = 8
        data[k + 1] = 24
        data[k + 2] = 44
        data[k + 3] = 103 * clamp(height / 4) * clamp(1 - (y - foot) / shadow) ** 2
      }
    }
  }
  ctx.putImageData(strip, 0, Math.round(ctx.canvas.height / 2) - above)
}
