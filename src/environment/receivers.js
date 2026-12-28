import { sampleSurface } from '../depth/project.js'
import { clamp } from './wind.js'
import { localLight } from './lighting.js'

const surface = [0, 0]
function ramp(a, b, x) {
  const u = clamp((x - a) / (b - a))
  return u * u * (3 - 2 * u)
}
// Use positive inverse-depth separation: the receiving surface must sit
// behind the source, but a distant ridge cannot receive a nearby shadow.
export function coupling(field, d, leaf) {
  const gap = d - field[0]
  return (
    field[1] *
    ramp(0.12, 0.31, field[0]) *
    ramp(leaf ? -0.035 : -0.055, leaf ? 0.06 : 0.04, gap) *
    (1 - ramp(0.22, leaf ? 0.71 : 0.65, gap))
  )
}
export function projectReceivers(pool, particles, terrain, probe, crop, w, h, mx, my, shift) {
  let count = 0
  if (!terrain) return 0
  for (const p of particles) {
    const leaf = p.kind === 2
    if ((!leaf && p.kind !== 3) || p.hold || p.depth > 1.58) continue
    const alpha = p.opacity * (p.visibility ?? 1)
    if (alpha < 0.025) continue
    const par = 11 * (1 - p.depth)
    const x = p.x + mx * par,
      y = p.y + my * par
    const u = (x / w - 0.5) / crop.z + 0.5 - crop.x,
      v = (y / h - 0.5) / crop.z + 0.5 - crop.y
    const field = sampleSurface(terrain, u, v, surface, shift)
    // Clip per pixel later. A source close to a silhouette may still
    // illuminate a neighbour whose depth differs from the centre sample.
    if (leaf && field[0] > p.depth + 0.1 && field[1] > 0.9) continue
    const r = (pool[count++] ??= {})
    r.receiver = true
    r.fixed = true
    r.depth = p.depth
    r.opacity = alpha
    r.seed = p.seed
    r.kind = leaf ? 2 : 10
    if (leaf) {
      const gap = clamp(p.depth - field[0], 0, 0.69)
      const dx = ((u - probe.direction[0]) * w) / h,
        dy = v - probe.direction[1] + 0.28
      const travel = (p.size * (0.095 + 1.39 * gap)) / Math.hypot(dx, dy, 0.36)
      r.x = x + dx * travel
      r.y = y + dy * travel
      r.size = p.size * (1 + 0.16 * gap)
      r.blur = 0.55 + 0.35 * p.blur + p.size * (0.014 + 0.21 * gap)
      for (const key of ['angle', 'index', 'aspect', 'roll', 'pitch', 'twist', 'dx', 'dy', 'u', 'v'])
        r[key] = p[key]
    } else {
      r.x = x
      r.y = y
      r.size = clamp(36 + p.size * 2.35, 44, 188)
      r.angle = r.roll = r.blur = 0
      r.aspect = 1
    }
  }
  return count
}

// CPU fallback: rasterize a small local attenuation tile. No full-frame
// readback. A leaf uses its own atlas silhouette and projected orientation.
export function drawReceiver(view, p, crop, fade, cell) {
  const leaf = p.kind === 2
  if (leaf && !view.atlas.ready) return
  const n = 32
  if (!view.receiverCtx) {
    const tile = document.createElement('canvas')
    tile.width = tile.height = n
    view.receiverCtx = tile.getContext('2d')
    view.pixels = view.receiverCtx.createImageData(n, n)
  }
  const g = view.receiverCtx,
    pixels = view.pixels
  const { w, h, terrain, probe } = view
  const u = (p.x / w - 0.5) / crop.z + 0.5 - crop.x,
    v = (p.y / h - 0.5) / crop.z + 0.5 - crop.y
  const light = localLight(probe, u, v, view.local)
  const key = probe.key * light[3] * (probe.enhanced ? (view.clouds?.solar ?? 1) : 1)
  const dark = 1 - ramp(0.18, 0.78, 0.2126 * light[0] + 0.7152 * light[1] + 0.0722 * light[2])
  const rgb = leaf ? [9, 8, 12] : [139 + 103 * p.seed, 245 - 60 * p.seed, 70 - 26 * p.seed]
  for (let j = 0, k = 0; j < n; j++)
    for (let i = 0; i < n; i++, k += 4) {
      const x = (i + 0.5) / n - 0.5,
        y = (j + 0.5) / n - 0.5
      const rr = 4 * (x * x + y * y)
      const field = sampleSurface(
        terrain,
        u + (x * p.size) / w / crop.z,
        v + (y * p.size) / h / crop.z,
        surface,
        view.shift,
      )
      const gap = p.depth - field[0]
      const weight = leaf
        ? 0.21 + 0.31 * key
        : (dark * 0.44 * (1 - ramp(0.34, 1, rr))) / (1 + 6.8 * rr + 12 * gap * gap)
      pixels.data[k] = rgb[0]
      pixels.data[k + 1] = rgb[1]
      pixels.data[k + 2] = rgb[2]
      pixels.data[k + 3] = 255 * coupling(field, p.depth, leaf) * weight
    }
  g.putImageData(pixels, 0, 0)
  if (leaf) {
    g.save()
    g.globalCompositeOperation = 'destination-in'
    g.translate(n / 2, n / 2)
    g.rotate(p.angle)
    g.scale(
      0.16 + 0.84 * Math.abs(Math.cos(p.roll)),
      p.aspect * Math.max(0.37, Math.abs(Math.cos(p.pitch))),
    )
    g.filter = 'blur(' + Math.min(5, (p.blur * n) / p.size) + 'px)'
    const span = cell >> 3
    g.drawImage(
      view.atlas.mips[3],
      (p.index % 4) * span,
      Math.floor(p.index / 4) * span,
      span,
      span,
      -n / 2,
      -n / 2,
      n,
      n,
    )
    g.restore()
  }
  view.ctx.save()
  view.ctx.globalAlpha = clamp(p.opacity * fade)
  view.ctx.drawImage(g.canvas, p.x - p.size / 2, p.y - p.size / 2, p.size, p.size)
  view.ctx.restore()
}
