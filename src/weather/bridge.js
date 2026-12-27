import { clamp } from '../environment/wind.js'

// A bridge owns exactly two beads. Mass remains on the beads until the
// contact has closed. xUnit converts a plate's fractional x to CSS pixels.
export function releaseBridge(d) {
  if (d.bond) d.bond.a.bond = d.bond.b.bond = null
}
export function bindDrops(a, b, xUnit, scale) {
  const dx = (b.x - a.x) * xUnit,
    dy = b.y - a.y
  const dist = Math.hypot(dx, dy),
    sum = (a.r + b.r) * scale
  // No visible neck for coincident centres or a fully swallowed bead.
  if (dist <= Math.max(Math.abs(a.r - b.r) * scale, sum * 0.31)) return false
  const span = Math.min(dist, sum + Math.min(a.r, b.r) * scale * 0.14)
  a.bond = b.bond = {
    a,
    b,
    dx: (dx * span) / dist,
    dy: (dy * span) / dist,
    t: 0,
    duration: clamp(0.109 + 0.009 * (a.r + b.r), 0.12, 0.225),
  }
  tighten(a.bond, xUnit)
  return true
}
function tighten(link, xUnit) {
  const { a, b, t } = link
  const weight = b.r ** 2 / (a.r ** 2 + b.r ** 2)
  const close = 1 - t * t * (3 - 2 * t)
  // Equal and opposite area-weighted corrections preserve the moving centre.
  const x = b.x - a.x - (link.dx * close) / xUnit,
    y = b.y - a.y - link.dy * close
  a.x += x * weight
  a.y += y * weight
  b.x -= x * (1 - weight)
  b.y -= y * (1 - weight)
}
export function advanceBridges(drops, dt, xUnit, join) {
  for (const d of drops) {
    const link = d.bond
    if (!link || link.a !== d) continue
    link.t = clamp(link.t + dt / link.duration)
    tighten(link, xUnit)
    if (link.t >= 1) {
      releaseBridge(d)
      join(d, link.b)
      link.b.consumed = true
    }
  }
  let n = 0
  for (const d of drops) if (!d.consumed) drops[n++] = d
  drops.length = n
}

// One lens with two lobes in a rotated local frame. Increase both radii
// as the caps overlap, correcting for the area of their intersection.
export function bridgeLens(emit, link, xUnit, scale, x, y, alpha) {
  const { a, b, t } = link
  const dx = (b.x - a.x) * xUnit,
    dy = b.y - a.y
  const d = Math.hypot(dx, dy)
  const A = a.r * scale,
    B = b.r * scale
  const area = Math.PI * (A * A + B * B)
  let overlap = 0
  if (d <= Math.abs(A - B)) overlap = Math.PI * Math.min(A, B) ** 2
  else if (d < A + B) {
    const segment = (r, x) =>
      r * r * Math.acos(clamp(x / r, -1, 1)) - x * Math.sqrt(Math.max(0, r * r - x * x))
    const cut = (d * d + A * A - B * B) / (2 * d)
    overlap = segment(A, cut) + segment(B, d - cut)
  }
  const grow = Math.sqrt(area / (area - overlap))
  const r = A * grow,
    s = B * grow
  const half = Math.max(r, s, (d + r + s) * 0.5) * 1.27
  const mid = (Math.max(r, d + s) + Math.min(-r, d - s)) * 0.5
  const angle = Math.atan2(dy, dx)
  const smooth = Math.min(r, s) * (0.39 + 1.2 * Math.sin(Math.PI * t)) * (1 - t * t)
  emit(
    x + a.x * xUnit + mid * Math.cos(angle),
    y + a.y + mid * Math.sin(angle),
    half,
    1,
    a.seed,
    9,
    alpha,
    angle,
    -mid / half,
    (d - mid) / half,
    r / half,
    s / half,
    smooth / half,
  )
}

// Sample the same smooth union in Canvas 2D. Each vertical cut through
// the bridge has one upper and one lower boundary.
export function traceBridge(ctx, p, r) {
  const { ax, bx, ar, br, neck } = p
  ctx.beginPath()
  for (const sign of [-1, 1]) {
    for (let j = 0; j <= 36; j++) {
      const x = (j / 18 - 1) * sign
      let lo = 0,
        hi = 1
      for (let n = 0; n < 9; n++) {
        const y = (lo + hi) / 2
        const a = Math.hypot(x - ax, y) - ar,
          b = Math.hypot(x - bx, y) - br
        const h = Math.max(0, neck - Math.abs(a - b))
        if (Math.min(a, b) - (0.25 * h * h) / Math.max(0.0001, neck) < 0) lo = y
        else hi = y
      }
      if (lo > 0) ctx.lineTo(r * x, r * lo * sign)
    }
  }
  ctx.closePath()
}
