import { clamp, rand } from '../environment/wind.js'

// Variable flash periods with a quick rise, exponential decay and, in
// some individuals, a much weaker second pulse.
export function pulse(t, seed) {
  const phase = t - Math.floor(t)
  const flash = (x) => (x < 0 ? 0 : (1 - Math.exp(-x * 54)) * Math.exp(-x * (6 + seed * 4)))
  return 0.068 + 1.65 * flash(phase) + (seed > 0.59 ? 0.72 * flash(phase - 0.32) : 0)
}

// Sample the neighbourhood at 6 Hz, retaining independent steering between
// samples. Distant layers don't steer or synchronize with the foreground.
export function flock(particles) {
  for (const p of particles) {
    let dx = 0,
      dy = 0,
      count = 0,
      sync = 0
    for (const b of particles) {
      if (p === b || Math.abs(b.depth - p.depth) > 0.5) continue
      const x = b.x - p.x,
        y = b.y - p.y,
        rr = x * x + y * y
      if (rr > 165 ** 2) continue
      const weight = rr < 28 ** 2 ? -2.6 : 0.093
      dx += x * weight
      dy += y * weight
      sync += Math.sin((b.beat - p.beat) * 6.283)
      count++
    }
    p.groupX = dx / Math.max(1, Math.sqrt(count))
    p.groupY = dy / Math.max(1, Math.sqrt(count))
    p.sync = sync / Math.max(1, count)
  }
}

export function flight(world, p, dt) {
  const { w, cards, time } = world
  p.beat += dt * (p.frequency + 0.028 * p.sync)
  p.alarm = Math.max(0, p.alarm - dt, clamp(Math.hypot(p.u, p.v) / 103))
  const phase = p.phase + time * (0.46 + p.seed * 0.43)
  const visit = cards.length && p.layer >= 2 && Math.sin(phase * 0.59) > 0.62 && p.alarm < 0.12
  const c = visit && cards[Math.floor(p.seed * cards.length)]
  const tx = c ? c.x + c.w * (0.13 + 0.74 * ((p.seed * 17) % 1)) : p.homeX
  const ty = c ? c.y - 6 : p.homeY
  const width = c ? 9 : Math.min(96, w * 0.16)
  const dx = tx + width * (Math.sin(phase) + 0.36 * Math.sin(phase * 2.35)) - p.x
  const dy = ty + width * (0.58 * Math.cos(phase * 1.48) + 0.19 * Math.cos(phase * 3.5)) - p.y
  const ease = (1 - Math.exp(-dt * 2.2)) * (1 - 0.85 * p.alarm)
  const speed = (32 + 23 * p.seed) * Math.sqrt(p.depth)
  p.flyX += (clamp(dx * 0.87 + p.groupX, -speed, speed) - p.flyX) * ease
  p.flyY += (clamp(dy * 0.97 + p.groupY, -speed, speed) - p.flyY) * ease
  p.opacity *=
    pulse(p.beat, p.seed) * (0.7 + 0.3 * Math.sin(phase * 0.3 + 2) ** 2) * (1 - p.alarm * 0.59)
  p.angle = Math.atan2(p.flyY, p.flyX)
  return [p.flyX, p.flyY]
}

export function initFlight(p) {
  return Object.assign(p, {
    frequency: rand(0.31, 0.76),
    beat: Math.random(),
    flyX: 0,
    flyY: 0,
    groupX: 0,
    groupY: 0,
    sync: 0,
    alarm: 0,
  })
}

// A nearby light casts a soft elliptical reflection clipped to the glass.
export function reflectFire(p, c, front) {
  if (p.layer < 1 || p.opacity < 0.07) return
  const x = clamp(p.x, c.x, c.x + c.w),
    y = clamp(p.y, c.y, c.y + c.w)
  const distance = Math.hypot(x - p.x, y - p.y)
  if (distance > 46) return
  const inside = distance === 0
  const fade = Math.exp(-distance * 0.062 - Math.abs(1 - p.depth) * 1.4)
  front.push({
    ...p,
    kind: 8,
    drawSize: undefined,
    drawAspect: undefined,
    coverage: 1,
    blur: 0.65,
    x: inside ? p.x : 2 * x - p.x,
    y: inside ? p.y : 2 * y - p.y,
    depth: 0.94,
    angle: 0,
    size: p.size * 1.86 + 18,
    aspect: 0.62,
    visibility: 1,
    opacity: p.opacity * (p.visibility ?? 1) * fade * (inside ? 0.38 : 0.74),
    fixed: true,
    clip: c,
  })
}
