import { clamp } from '../environment/wind.js'

// All values are runtime-only. At both slider endpoints preserve the
// selected shade. The derivative stays positive throughout the range.
export function backdrop(shade, probe) {
  const s = shade / 100
  const relief = probe ? clamp(0.8 * Math.sqrt(probe.median) + 0.55 * probe.white) * 0.78 : 0
  return {
    shade: s * (1 - relief * (1 - s / 0.85)),
    vignette: (56 / 255) * (1 - relief),
  }
}

export function cardLight({ light, busy }, shade, tint, enhanced, plates, mean = light) {
  const gain = clamp((light * (1 - shade) - 0.38) * 2.2 + busy * (enhanced ? 1 : 0.55))
  return {
    tint: Math.min(0.92, tint / 100 + (enhanced ? 0.195 : 0.125) * gain),
    shadow: 0.16 + (enhanced ? (plates ? 0.38 : 0.72) : 0.25) * gain,
    ink: enhanced ? 1 - 0.14 * clamp((0.34 - mean) / 0.24) * (1 - 0.65 * gain) : 1,
  }
}
