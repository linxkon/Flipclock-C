import { clamp } from './wind.js'

// Inverse of the photograph's CSS overscan, animated zoom about the chosen
// anchor and pointer translation. Blur overscan is already in sourceRect.
export function cameraCrop(w, h, stats, margin, mx, my, zoom) {
  const { fx = 50, fy = 50 } = stats || {}
  const k = 0.035 * zoom,
    z = (1 + k) * margin
  return {
    x: (((mx * 7) / w) * (1 + k) + (0.5 - fx * 0.01) * k) / z,
    y: (((my * 7) / h) * (1 + k) + (0.5 - fy * 0.01) * k) / z,
    z,
  }
}

// Depth is inverse distance relative to the glass plane. Radius in CSS px,
// continuous across all five simulation layers and independent of display DPR.
export function confusion(depth, aperture) {
  const d = depth - 1
  return Math.abs(d) * aperture * (d > 0 ? 1 + 0.64 * d : 0.68)
}
export function cameraAperture(w, h) {
  return 2.55 * clamp(Math.sqrt((w * h) / 1e6), 0.72, 1.55)
}

// Keep collision span, droplet mass and drag independent of the lens.
// For small sources the area grows with the PSF, so lower peak intensity.
export function focusParticle(p, aperture) {
  const radius = p.hold || p.fixed ? 0 : confusion(p.depth, aperture)
  p.drawSize = p.size
  p.drawAspect = p.aspect
  p.coverage = 1
  if (p.kind === 2) {
    p.blur = 0.12 + radius
    return
  }
  if (!radius) {
    p.blur = 0
    return
  }
  const width = Math.max(0.3, p.size)
  const core = width * (p.kind === 3 ? 0.073 : p.kind === 4 ? 0.29 : p.kind === 1 ? 0.5 : 0.68)
  const disc = 2 * radius
  const spread = Math.sqrt(core * core + disc * disc)
  p.blur = clamp(disc / spread)
  if (p.kind === 1) {
    p.drawSize = Math.sqrt(width * width + disc * disc)
    p.drawAspect = Math.max(1, (width * p.aspect + disc) / p.drawSize)
    p.coverage = Math.sqrt(width / p.drawSize)
  } else {
    p.drawSize = width + (spread - core) * (p.kind === 3 ? 0.84 : 1.23)
    p.coverage = Math.pow(core / spread, p.kind === 3 ? 0.55 : 0.78)
  }
}
